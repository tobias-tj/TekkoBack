import { NextFunction, Request, Response } from 'express';

/**
 * Valida la presencia del header Bearer token antes de procesar
 * la eliminación de cuenta autenticada.
 */
export const deleteAccountValidation = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Token de autorización requerido.',
      errorCode: 'UNAUTHORIZED',
    });
  }
  const token = authHeader.substring(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Token de autorización inválido.',
      errorCode: 'UNAUTHORIZED',
    });
  }
  return next();
};
