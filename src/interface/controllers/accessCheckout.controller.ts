import { CreateParentDto } from '../../domain/interfaces/dto/parent/CreateParentDto';
import { NextFunction, Request, Response } from 'express';
import { generatePinSecurity } from '../../utils/generatePinSecurity';
import { CreateKidDto } from '../../domain/interfaces/dto/kids/CreateKidDto';
import { RegisterParent } from '../../usecases/parent_register/register';
import { RegisterKid } from '../../usecases/kid_register/register';
import { LoginParent } from '../../usecases/parent_login/login';
import { logger } from '../../infrastructure/logger';
import { PinSecurity } from '../../usecases/parent_pin/pin_security';
import { validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import {
  decodeToken,
  SECRET_KEY,
} from '../../domain/interfaces/middleware/jwtMiddleware';
import { EmailConfirm } from '../../usecases/parent_email_confirm/emailConfirm';
import { ResetPassword } from '../../usecases/paren_reset_password/resetPassword';
import { SendPinByEmail } from '../../usecases/send_pin_email/send_pin_by_email';
import { DeleteParentAccount } from '../../usecases/parent_delete_account/deleteAccount';
import { verifyAppleIdentityToken } from '../../utils/appleVerifyToken';
import googleClient from '../../utils/googleVerifyToken';

export class AccessCheckoutController {
  constructor(
    private registerParentUseCase: RegisterParent,
    private registerKidUseCase: RegisterKid,
    private loginParentUseCase: LoginParent,
    private accessPinSecurity: PinSecurity,
    private emailConfirm: EmailConfirm,
    private resetPasswordAccount: ResetPassword,
    private sendPinByEmail: SendPinByEmail,
    private deleteParentAccount: DeleteParentAccount,
  ) {}

  async loginCheckoutProcess(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body;

      const loginResult = await this.loginParentUseCase.execute(
        email,
        password,
      );

      if (!loginResult.parentId) {
        let statusCode = 401;
        let errorMessage = 'Credenciales inválidas';

        // Personalizar mensajes según el error
        if (loginResult.error === 'EMAIL_NOT_EXIST') {
          errorMessage = 'Email no registrado';
        } else if (loginResult.error === 'PASSWORD_NOT_FOUND') {
          errorMessage = 'Contraseña incorrecta';
        } else if (loginResult.error === 'PARENT_NOT_FOUND') {
          statusCode = 404;
          errorMessage = 'No se encontró perfil completo del usuario';
        }

        return res.status(statusCode).json({
          success: false,
          message: errorMessage,
          errorCode: loginResult.error,
        });
      }

      const token = jwt.sign(
        {
          parentId: loginResult.parentId,
          childrenId: loginResult.childrenId,
          email: email,
        },
        SECRET_KEY || '',
      );

      logger.info('El token generado exitosamente');

      // Login exitoso
      return res.status(200).json({
        success: true,
        message: 'Login exitoso',
        data: {
          token,
        },
      });
    } catch (error) {
      logger.error('Error inesperado en loginCheckoutProcess:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
        errorCode: 'INTERNAL_SERVER_ERROR',
      });
    }
  }

  async loginAdminCheckoutProcess(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { email, password } = req.body;

      const loginResult = await this.loginParentUseCase.executeLoginAdmin(
        email,
        password,
      );

      if (!loginResult.parentId) {
        let statusCode = 401;
        let errorMessage = 'Credenciales inválidas';

        if (loginResult.error === 'EMAIL_NOT_EXIST') {
          errorMessage = 'Email no registrado';
        } else if (loginResult.error === 'PASSWORD_NOT_FOUND') {
          errorMessage = 'Contraseña incorrecta';
        } else if (loginResult.error === 'EMAIL_NOT_ADMIN') {
          errorMessage = 'Este usuario no tiene permisos de administrador';
        } else if (loginResult.error === 'PARENT_NOT_FOUND') {
          statusCode = 404;
          errorMessage = 'No se encontró perfil del usuario';
        }

        return res.status(statusCode).json({
          success: false,
          message: errorMessage,
          errorCode: loginResult.error,
        });
      }

      const token = jwt.sign(
        {
          parentId: loginResult.parentId,
          email,
        },
        SECRET_KEY || '',
        {
          expiresIn: '1h',
        },
      );

      logger.info('El token generado exitosamente');

      // Login exitoso
      return res.status(200).json({
        success: true,
        message: 'Login exitoso',
        data: {
          token,
        },
      });
    } catch (error) {
      logger.error('Error inesperado en loginAdminCheckoutProcess:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
        errorCode: 'INTERNAL_SERVER_ERROR',
      });
    }
  }

  async registerCheckoutProcess(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { fullNameParent, email, password, nameKid, ageKid } = req.body;

      const pinSecurity = generatePinSecurity(8);

      const createParentDTO = new CreateParentDto(
        pinSecurity,
        email,
        password,
        fullNameParent,
      );

      const parentResult =
        await this.registerParentUseCase.execute(createParentDTO);

      if (!parentResult.parentId) {
        const errorMessage =
          parentResult.error === 'EMAIL_ALREADY_EXISTS'
            ? 'El email ya está registrado'
            : 'Error al registrar la cuenta del padre';

        return res.status(409).json({
          success: false,
          message: errorMessage,
          errorCode: parentResult.error,
        });
      }

      const createKidsDTO = new CreateKidDto(
        nameKid,
        ageKid,
        parentResult.parentId,
      );

      const kidId = await this.registerKidUseCase.execute(createKidsDTO);

      if (!kidId) {
        return res.status(500).json({
          success: false,
          message: 'Error al registrar el perfil del niño',
        });
      }

      const token = jwt.sign(
        {
          parentId: parentResult.parentId,
          childrenId: kidId,
          email: email,
        },
        SECRET_KEY || '',
      );

      logger.info('El token generado exitosamente');

      return res.status(201).json({
        success: true,
        message: 'Registro completado exitosamente',
        data: {
          token,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  private async completeSocialAuth(
    res: Response,
    params: {
      provider: 'Google' | 'Apple';
      email: string;
      fullName: string;
      nameKid: unknown;
      ageKid: unknown;
    },
  ) {
    const { provider, email, fullName, nameKid, ageKid } = params;

    const loginResult =
      provider === 'Apple'
        ? await this.loginParentUseCase.executeLoginApple(email)
        : await this.loginParentUseCase.executeLoginGoogle(email);

    if (loginResult.parentId) {
      const token = jwt.sign(
        {
          parentId: loginResult.parentId,
          childrenId: loginResult.childrenId,
          email,
        },
        SECRET_KEY || '',
      );

      return res.status(200).json({
        success: true,
        message: `Login con ${provider} exitoso`,
        data: { token },
      });
    }

    // Una cuenta nueva o incompleta necesita los datos del perfil infantil.
    if (nameKid === undefined && ageKid === undefined) {
      return res.status(200).json({
        success: true,
        data: { requiresChildProfile: true },
      });
    }

    if (
      typeof nameKid !== 'string' ||
      !nameKid.trim() ||
      typeof ageKid !== 'number' ||
      !Number.isInteger(ageKid) ||
      ageKid < 0 ||
      ageKid > 17
    ) {
      return res.status(400).json({
        success: false,
        message: 'Ingresa el nombre del niño y una edad válida de 0 a 17 años.',
      });
    }

    const pinSecurity = generatePinSecurity(8);
    // Generamos una contraseña aleatoria para cumplir con el DTO.
    const randomPassword = crypto.randomUUID();
    const safeName = fullName.trim() || email.split('@')[0] || 'Familia Tekko';

    const parentDTO = new CreateParentDto(
      pinSecurity,
      email,
      randomPassword,
      safeName,
    );

    const registerSocial = (dto: CreateParentDto) =>
      provider === 'Apple'
        ? this.registerParentUseCase.executeRegisterApple(
            dto,
            nameKid.trim(),
            ageKid,
          )
        : this.registerParentUseCase.executeRegisterGoogle(
            dto,
            nameKid.trim(),
            ageKid,
          );

    let parentResult = await registerSocial(parentDTO);
    if (parentResult.error === 'EMAIL_ALREADY_EXISTS') {
      parentResult = await registerSocial(parentDTO);
    }

    if (!parentResult.parentId || !parentResult.childrenId) {
      return res.status(500).json({
        success: false,
        message: `Error al registrar la cuenta del padre con ${provider}`,
      });
    }

    const token = jwt.sign(
      {
        parentId: parentResult.parentId,
        childrenId: parentResult.childrenId,
        email,
      },
      SECRET_KEY || '',
    );

    return res.status(201).json({
      success: true,
      message: `Registro con ${provider} completado exitosamente`,
      data: { token },
    });
  }

  async authGoogle(req: Request, res: Response, next: NextFunction) {
    try {
      const { idToken, nameKid, ageKid } = req.body;

      if (typeof idToken !== 'string' || !idToken.trim()) {
        return res.status(400).json({
          success: false,
          message: 'El token de Google es requerido',
        });
      }

      // Verificar token con Google
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: process.env.GOOGLE_WEB_CLIENT_ID,
      });

      const payload = ticket.getPayload();

      if (!payload?.email) {
        return res.status(400).json({
          success: false,
          message: 'Google no proporcionó un email válido',
        });
      }

      if (!payload.email_verified) {
        return res.status(401).json({
          success: false,
          message: 'El correo no está verificado por Google',
        });
      }

      return await this.completeSocialAuth(res, {
        provider: 'Google',
        email: payload.email,
        fullName: payload.name || 'Sin Nombre',
        nameKid,
        ageKid,
      });
    } catch (error) {
      next(error);
    }
  }

  async authApple(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Datos inválidos para iniciar sesión con Apple.',
          errors: errors.array(),
        });
      }

      const { identityToken, fullName, nameKid, ageKid } = req.body;

      let applePayload;
      try {
        applePayload = await verifyAppleIdentityToken(identityToken);
      } catch (verifyError) {
        logger.warn('Error verificando token de Apple:', verifyError);
        return res.status(401).json({
          success: false,
          message: 'El token de Apple no es válido o expiró.',
        });
      }

      if (!applePayload.emailVerified) {
        return res.status(401).json({
          success: false,
          message: 'El correo no está verificado por Apple.',
        });
      }

      const normalizedName =
        typeof fullName === 'string' && fullName.trim().length > 0
          ? fullName.trim()
          : '';

      return await this.completeSocialAuth(res, {
        provider: 'Apple',
        email: applePayload.email,
        fullName: normalizedName,
        nameKid,
        ageKid,
      });
    } catch (error) {
      next(error);
    }
  }

  async securityPin(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { pinSecurity } = req.body;

      const authHeader = req.headers.authorization;

      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401);
      }

      const decoded = decodeToken(token);
      logger.info(decoded);

      if (!decoded?.parentId || !decoded?.childrenId || !decoded?.email) {
        return res
          .status(401)
          .json({ error: 'Error autenticando Token, faltan datos' });
      }

      const pinResult = await this.accessPinSecurity.execute(
        pinSecurity,
        Number(decoded.parentId),
      );

      if (!pinResult.isValid) {
        return res.status(401).json({
          success: false,
          message: 'PIN inválido o no coincide con el padre/madre',
        });
      }

      return res.status(200).json({
        success: true,
        message: 'PIN verificado correctamente',
        parentInfo: pinResult.parentInfo,
      });
    } catch (error) {
      logger.error('Error en securityPin controller:', error);
      next(error);
    }
  }

  async recoverAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { emailAccount } = req.body;

      const emailValid = await this.emailConfirm.execute(emailAccount);

      if (!emailValid) {
        return res.status(409).json({
          success: false,
          message: 'El correo electronico no existe en Tekko',
        });
      }

      await this.resetPasswordAccount.execute(emailAccount);
      return res.status(201).json({
        success: true,
        message: 'Nueva contraseña generada y enviada por correo.',
      });
    } catch (error) {
      next(error);
    }
  }

  async senderPinByEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const authHeader = req.headers.authorization;

      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401);
      }

      const decoded = decodeToken(token);

      if (!decoded?.parentId || !decoded?.childrenId || !decoded?.email) {
        return res
          .status(401)
          .json({ error: 'Error autenticando Token, faltan datos' });
      }

      await this.sendPinByEmail.execute(
        Number(decoded.parentId),
        decoded.email,
      );

      return res.status(201).json({
        success: true,
        message: 'El pin enviado correctamente.',
      });
    } catch (error) {
      next(error);
    }
  }

  async getAppVersion(req: Request, res: Response, next: NextFunction) {
    try {
      const appVersion = {
        minVersion: process.env.MIN_APP_VERSION,
        latestVersion: process.env.LATEST_APP_VERSION,
        forceUpdate: true,
      };
      return res.status(200).json({
        success: true,
        message: 'Versión de la aplicación obtenida correctamente.',
        data: appVersion,
      });
    } catch (error) {
      next(error);
    }
  }

  async deleteAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const authHeader = req.headers.authorization;
      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401).json({
          success: false,
          message: 'No autorizado.',
          errorCode: 'UNAUTHORIZED',
        });
      }

      const decoded = decodeToken(token);
      if (!decoded?.parentId || !decoded?.email) {
        return res.status(401).json({
          success: false,
          message: 'Error autenticando Token, faltan datos.',
          errorCode: 'INVALID_TOKEN',
        });
      }

      const result = await this.deleteParentAccount.execute(
        Number(decoded.parentId),
      );

      if (!result.deleted) {
        return res.status(404).json({
          success: false,
          message: 'No se encontró la cuenta solicitada.',
          errorCode: 'ACCOUNT_NOT_FOUND',
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Cuenta y datos familiares eliminados correctamente.',
      });
    } catch (error) {
      logger.error('Error en deleteAccount:', error);
      next(error);
    }
  }
}
