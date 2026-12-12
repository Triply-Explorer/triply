import { Router } from 'express';
import { getRates } from '../controllers/currency.controller.js';

export const currencyRouter = Router();

currencyRouter.get('/rates', getRates);
