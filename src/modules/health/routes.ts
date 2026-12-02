import { Router } from 'express';
import { health } from './controller.js';

export const healthRouter = Router();
healthRouter.get('/', health);
