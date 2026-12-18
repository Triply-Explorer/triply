/**
 * Route optimization suggestion (GET /trips/:tripId/route-suggestion, api-contract §7.12).
 * The trip starts in its first city; the suggestion visits the other cities in the order with
 * the shortest total great-circle distance (an open path, no return). Up to 9 cities every order
 * is tried (exact); above that nearest neighbour + 2-opt gives a good order quickly. Nothing is
 * changed: to apply it the client sends `suggested.order` to PUT /trips/:tripId/destinations/order.
 */
import { prisma } from '../config/database.js';
import type { TripDestination } from '../types/trip.js';
import { findTripFor } from './trip.service.js';

export const EXACT_LIMIT = 9;
const EARTH_RADIUS_KM = 6371.0088;

export interface RouteLeg {
  from: string;
  to: string;
  distanceKm: number;
}

export interface RoutePlan {
  /** Trip–city link ids (TripDestination.id) in visiting order. */
  order: string[];
  distanceKm: number;
  legs: RouteLeg[];
}

export interface RouteSuggestion {
  current: RoutePlan;
  suggested: RoutePlan;
  savingKm: number;
  /** true when the current order is already (one of) the shortest. */
  alreadyBest: boolean;
  method: 'exact' | 'heuristic';
}

type Point = Pick<TripDestination, 'id' | 'cityId' | 'latitude' | 'longitude'>;

/** Great-circle (haversine) distance in kilometres. */
export function distanceKm(a: Pick<Point, 'latitude' | 'longitude'>, b: Pick<Point, 'latitude' | 'longitude'>): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const round1 = (value: number) => Math.round(value * 10) / 10;

function pathLength(order: number[], d: number[][]): number {
  let total = 0;
  for (let i = 1; i < order.length; i += 1) total += d[order[i - 1]!]![order[i]!]!;
  return total;
}

/** Every order of the cities after the first (Heap's algorithm); keeps the shortest. */
function exactOrder(n: number, d: number[][]): number[] {
  const rest = Array.from({ length: n - 1 }, (_, i) => i + 1);
  let best = [0, ...rest];
  let bestLength = pathLength(best, d);
  const c = new Array<number>(rest.length).fill(0);
  let i = 0;
  while (i < rest.length) {
    if (c[i]! < i) {
      const j = i % 2 === 0 ? 0 : c[i]!;
      [rest[j], rest[i]] = [rest[i]!, rest[j]!];
      const candidate = [0, ...rest];
      const length = pathLength(candidate, d);
      if (length < bestLength - 1e-9) {
        best = candidate;
        bestLength = length;
      }
      c[i]! += 1;
      i = 0;
    } else {
      c[i] = 0;
      i += 1;
    }
  }
  return best;
}

/** Nearest neighbour from the first city, then 2-opt until no reversal shortens the path. */
function heuristicOrder(n: number, d: number[][]): number[] {
  const order = [0];
  const left = new Set(Array.from({ length: n - 1 }, (_, i) => i + 1));
  while (left.size > 0) {
    const last = order[order.length - 1]!;
    let next = -1;
    for (const candidate of left) if (next === -1 || d[last]![candidate]! < d[last]![next]!) next = candidate;
    order.push(next);
    left.delete(next);
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < n - 1; i += 1) {
      for (let k = i + 1; k < n; k += 1) {
        const before = d[order[i - 1]!]![order[i]!]! + (k + 1 < n ? d[order[k]!]![order[k + 1]!]! : 0);
        const after = d[order[i - 1]!]![order[k]!]! + (k + 1 < n ? d[order[i]!]![order[k + 1]!]! : 0);
        if (after < before - 1e-9) {
          order.splice(i, k - i + 1, ...order.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return order;
}

function plan(points: Point[], order: number[], d: number[][]): RoutePlan {
  const legs = order.slice(1).map((to, index) => {
    const from = order[index]!;
    return { from: points[from]!.id, to: points[to]!.id, distanceKm: round1(d[from]![to]!) };
  });
  return { order: order.map((index) => points[index]!.id), distanceKm: round1(pathLength(order, d)), legs };
}

/** The suggestion for a list of cities in their current order (pure: exported for tests). */
export function suggestRoute(points: Point[]): RouteSuggestion {
  const n = points.length;
  const d = points.map((a) => points.map((b) => distanceKm(a, b)));
  const current = Array.from({ length: n }, (_, i) => i);
  const method = n <= EXACT_LIMIT ? 'exact' : 'heuristic';
  let best = n <= 2 ? current : method === 'exact' ? exactOrder(n, d) : heuristicOrder(n, d);
  // Never suggest a longer route than the one the user already has.
  if (pathLength(best, d) >= pathLength(current, d) - 1e-6) best = current;
  const currentPlan = plan(points, current, d);
  const suggestedPlan = plan(points, best, d);
  return {
    current: currentPlan,
    suggested: suggestedPlan,
    savingKm: round1(Math.max(0, pathLength(current, d) - pathLength(best, d))),
    alreadyBest: best === current,
    method,
  };
}

export async function getRouteSuggestion(userId: string, tripId: string): Promise<RouteSuggestion> {
  const trip = await findTripFor(prisma, userId, tripId);
  return suggestRoute(trip.destinations);
}
