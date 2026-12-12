import { Router } from 'express';
import { deleteFavorite, getFavorites, putFavorite } from '../controllers/favorite.controller.js';
import { requireAuth } from '../middleware/requireAuth.js';

export const favoriteRouter = Router();

favoriteRouter.use(requireAuth);
favoriteRouter.get('/', getFavorites);
favoriteRouter.put('/:slug', putFavorite);
favoriteRouter.delete('/:slug', deleteFavorite);
