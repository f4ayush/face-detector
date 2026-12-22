import { Router } from 'express';
import { z } from 'zod';
import { parseOrThrow } from '../lib/validate.js';
import * as imageService from '../services/image.service.js';

const idParams = z.object({ id: z.uuid() });

export const imagesRouter = Router();

imagesRouter.get('/:id', async (req, res) => {
  const { id } = parseOrThrow(idParams, req.params, 'image id');
  res.json(await imageService.getImage(id));
});

imagesRouter.delete('/:id', async (req, res) => {
  const { id } = parseOrThrow(idParams, req.params, 'image id');
  await imageService.deleteImage(id);
  res.status(204).end();
});

imagesRouter.post('/:id/retry', async (req, res) => {
  const { id } = parseOrThrow(idParams, req.params, 'image id');
  res.status(202).json(await imageService.retryImage(id));
});
