import { Router } from 'express';
import { getCountries, getCountry } from '../controllers/country.controller.js';

export const countryRouter = Router();

countryRouter.get('/', getCountries);
countryRouter.get('/:code', getCountry);
