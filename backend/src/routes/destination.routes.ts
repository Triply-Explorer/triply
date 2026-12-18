import { Router } from 'express';
import { getDestination, getDestinations } from '../controllers/destination.controller.js';
import { getImages, getPlaces, getRandomDestination, getTime } from '../controllers/destinationExtras.controller.js';
import { getGuide } from '../controllers/guide.controller.js';
import { getFoods } from '../controllers/localFood.controller.js';
import { getWeather } from '../controllers/weather.controller.js';

export const destinationRouter = Router();

destinationRouter.get('/', getDestinations);
// Must precede '/:slug': "random" is a reserved word, never a destination slug.
destinationRouter.get('/random', getRandomDestination);
destinationRouter.get('/:slug', getDestination);
destinationRouter.get('/:slug/weather', getWeather);
destinationRouter.get('/:slug/guide', getGuide);
destinationRouter.get('/:slug/foods', getFoods);
destinationRouter.get('/:slug/images', getImages);
destinationRouter.get('/:slug/places', getPlaces);
destinationRouter.get('/:slug/time', getTime);
