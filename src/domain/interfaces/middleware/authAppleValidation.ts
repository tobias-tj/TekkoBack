import { body } from 'express-validator';

export const authAppleValidation = [
  body('identityToken')
    .isString()
    .withMessage('El token de Apple debe ser texto.')
    .trim()
    .notEmpty()
    .withMessage('El token de Apple (identityToken) es obligatorio.'),
  body('fullName')
    .optional({ nullable: true })
    .isString()
    .withMessage('El nombre completo debe ser texto.'),
];
