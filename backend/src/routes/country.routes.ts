import { Router } from 'express';
import { getCountries } from '../controllers/country.controller.js';

export const countryRouter = Router();

countryRouter.get('/', getCountries);
