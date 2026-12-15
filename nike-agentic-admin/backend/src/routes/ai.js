import express from 'express';
import { verifyHumanJwt } from '../middleware/auth.js';
import { processAiCommand, confirmAiAction, cancelAiAction } from '../services/geminiService.js';

const router = express.Router();

router.use(verifyHumanJwt);

router.post('/command', async (req, res, next) => {
  try {
    const { prompt } = req.body || {};
    const result = await processAiCommand({ prompt, user: req.user });
    if (result.status === 'FORBIDDEN') {
      return res.status(403).json(result);
    }
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/confirm', async (req, res, next) => {
  try {
    const { confirmationId } = req.body || {};
    const result = await confirmAiAction({ confirmationId, user: req.user });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/cancel', async (req, res) => {
  const { confirmationId } = req.body || {};
  const result = cancelAiAction({ confirmationId, user: req.user });
  return res.json(result);
});

export default router;
