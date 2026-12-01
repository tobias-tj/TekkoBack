import { body } from 'express-validator';
import {
  DEVICE_PLATFORMS,
  DEVICE_ROLES,
} from '../dto/devices/RegisterDeviceDto';

/**
 * Validaciones HTTP de entrada para registrar o refrescar un dispositivo.
 * NOTA: `parentId` y `childrenId` NO se exigen en `req.body` porque se extraen
 * directamente del JWT autenticado para evitar que un cliente modifique
 * dispositivos de otra familia.
 */
export const registerDeviceValidation = [
  body('installationId')
    .isString()
    .withMessage('El ID de instalación debe ser texto.')
    .trim()
    .notEmpty()
    .withMessage('El ID de instalación es obligatorio.')
    .isLength({ max: 100 })
    .withMessage('El ID de instalación no puede superar 100 caracteres.'),

  body('fcmToken')
    .isString()
    .withMessage('El token FCM debe ser texto.')
    .trim()
    .notEmpty()
    .withMessage('El token del dispositivo (fcmToken) es obligatorio.'),

  body('deviceRole')
    .notEmpty()
    .withMessage('El rol del dispositivo es obligatorio.')
    .isIn([...DEVICE_ROLES])
    .withMessage('deviceRole debe ser PARENT, CHILD o SHARED.'),

  body('platform')
    .notEmpty()
    .withMessage('La plataforma es obligatoria.')
    .isIn([...DEVICE_PLATFORMS])
    .withMessage('platform debe ser android o ios.'),

  body('deviceLabel')
    .optional()
    .isString()
    .withMessage('deviceLabel debe ser texto.')
    .trim()
    .isLength({ max: 80 })
    .withMessage('deviceLabel no puede superar 80 caracteres.'),
];

/**
 * Validaciones HTTP para actualizar rol o preferencias booleanas de un dispositivo.
 */
export const updateDevicePreferencesValidation = [
  body('installationId')
    .isString()
    .withMessage('El ID de instalación debe ser texto.')
    .trim()
    .notEmpty()
    .withMessage('El ID de instalación es obligatorio.')
    .isLength({ max: 100 })
    .withMessage('El ID de instalación no puede superar 100 caracteres.'),

  body('deviceRole')
    .optional()
    .isIn([...DEVICE_ROLES])
    .withMessage('deviceRole debe ser PARENT, CHILD o SHARED.'),

  body('notifyTasks')
    .optional()
    .isBoolean()
    .withMessage('notifyTasks debe ser true o false.'),

  body('notifyActivities')
    .optional()
    .isBoolean()
    .withMessage('notifyActivities debe ser true o false.'),

  body('notifyCompletions')
    .optional()
    .isBoolean()
    .withMessage('notifyCompletions debe ser true o false.'),
];

/**
 * Validaciones HTTP para desactivar un dispositivo al cerrar sesión.
 */
export const deactivateDeviceValidation = [
  body('installationId')
    .isString()
    .withMessage('El ID de instalación debe ser texto.')
    .trim()
    .notEmpty()
    .withMessage('El ID de instalación es obligatorio.')
    .isLength({ max: 100 })
    .withMessage('El ID de instalación no puede superar 100 caracteres.'),
];
