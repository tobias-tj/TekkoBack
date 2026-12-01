import fs from 'fs';
import path from 'path';
import {
  App,
  cert,
  getApps,
  initializeApp,
  ServiceAccount,
} from 'firebase-admin/app';
import {
  BatchResponse,
  getMessaging,
  Message,
  Messaging,
} from 'firebase-admin/messaging';
import { logger } from '../logger';

/**
 * Payload de entrada para enviar una notificación push a uno o más dispositivos.
 *
 * IMPORTANTE (Privacidad Infantil):
 * `title` y `body` se muestran en la pantalla bloqueada del teléfono/tablet.
 * Usa siempre textos genéricos en español (sin nombre del niño, puntajes, PIN ni ubicación).
 */
export interface PushNotificationPayload {
  tokens: string[];
  title: string;
  body: string;
  /**
   * Datos clave-valor (siempre strings) que la app lee al tocar la notificación
   * o recibirla en primer plano para navegar o evitar duplicados.
   */
  data?: {
    route?: string;
    type?: string;
    eventId?: string;
    [key: string]: string | undefined;
  };
}

/**
 * Resultado resumido del envío hacia Firebase Cloud Messaging (FCM).
 * `invalidTokens` contiene tokens caducados o desinstalados que deben marcarse
 * como `is_active = FALSE` en la tabla `dispositivos_fcm`.
 */
export interface PushSendResult {
  successCount: number;
  failureCount: number;
  invalidTokens: string[];
}

/**
 * Servicio central de notificaciones push usando `firebase-admin` v14+.
 * Utiliza `messaging.sendEach(Message[])` (API moderna no deprecada) en lotes
 * de hasta 500 mensajes sin mezclar lógica SQL ni HTTP.
 */
export class FirebasePushService {
  private static app: App | null = null;
  private static messaging: Messaging | null = null;
  private static initialized = false;

  /**
   * Inicializa Firebase Admin una sola vez bajo demanda.
   *
   * Orden de carga de credenciales:
   * 1. Variables individuales de entorno (`FIREBASE_PROJECT_ID`,
   *    `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) — ideal en servidor/nube.
   * 2. Archivo JSON local indicado en `FIREBASE_SERVICE_ACCOUNT_PATH`
   *    (o `./firebaseTekko.json` por defecto) — ideal en desarrollo local.
   */
  private static ensureInitialized(): boolean {
    if (this.initialized && this.messaging !== null) {
      return true;
    }

    try {
      if (getApps().length > 0) {
        this.app = getApps()[0];
        this.messaging = getMessaging(this.app);
        this.initialized = true;
        return true;
      }

      const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
      const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;

      if (projectId && clientEmail && rawPrivateKey) {
        this.app = initializeApp({
          credential: cert({
            projectId,
            clientEmail,
            privateKey: rawPrivateKey.replace(/\\n/g, '\n'),
          }),
        });
        this.messaging = getMessaging(this.app);
        this.initialized = true;
        logger.info('FirebasePushService inicializado con variables de entorno');
        return true;
      }

      const configuredPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
      const possiblePaths = [
        configuredPath
          ? path.isAbsolute(configuredPath)
            ? configuredPath
            : path.resolve(process.cwd(), configuredPath)
          : null,
        path.resolve(process.cwd(), 'firebaseTekko.json'),
      ].filter(Boolean) as string[];

      const resolvedPath = possiblePaths.find((candidate) =>
        fs.existsSync(candidate),
      );

      if (!resolvedPath) {
        logger.warn(
          'FirebasePushService no encontró credenciales de Firebase; las notificaciones push quedarán omitidas hasta configurarlas.',
        );
        return false;
      }

      const rawJson = fs.readFileSync(resolvedPath, 'utf8');
      const serviceAccount = JSON.parse(rawJson) as ServiceAccount;

      this.app = initializeApp({
        credential: cert(serviceAccount),
      });
      this.messaging = getMessaging(this.app);
      this.initialized = true;

      logger.info(
        `FirebasePushService inicializado con proyecto: ${serviceAccount.projectId || 'tekko'}`,
      );
      return true;
    } catch (error) {
      logger.error('Error inicializando FirebasePushService:', error);
      return false;
    }
  }

  /** Convierte `data` al mapa `Record<string, string>` requerido por FCM. */
  private static sanitizeData(
    data?: PushNotificationPayload['data'],
  ): Record<string, string> {
    const sanitizedData: Record<string, string> = {};
    if (!data) return sanitizedData;

    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'string' && value.trim().length > 0) {
        sanitizedData[key] = value;
      }
    }
    return sanitizedData;
  }

  /** Detecta códigos de FCM que indican FID/token caducado o app desinstalada. */
  private static isTokenInvalidError(code?: string): boolean {
    return (
      code === 'messaging/installation-id-not-registered' ||
      code === 'messaging/registration-token-not-registered' ||
      code === 'messaging/invalid-registration-token' ||
      code === 'messaging/invalid-recipient' ||
      code === 'messaging/invalid-argument'
    );
  }

  /**
   * Los clientes modernos (`firebase_messaging` ^17 con `register()`/`onRegistered`)
   * envían un Firebase Installation ID (FID), mientras que los tokens FCM legados
   * contienen `:` y superan los 64 caracteres.
   */
  private static isLegacyRegistrationToken(target: string): boolean {
    return target.includes(':') || target.length > 64;
  }

  /** Construye el payload `Message` usando `FidMessage` para FIDs y fallback legado si aplica. */
  private static buildMessage(
    target: string,
    notification: { title: string; body: string },
    data: Record<string, string>,
  ): Message {
    const baseMessage = {
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data,
      android: {
        priority: 'high' as const,
        notification: {
          sound: 'default',
          channelId: 'tekko_channel',
        },
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
          },
        },
      },
    };

    if (this.isLegacyRegistrationToken(target)) {
      return {
        ...baseMessage,
        token: target,
      } as Message;
    }

    return {
      ...baseMessage,
      fid: target,
    };
  }

  /** Envía una notificación push a un único dispositivo (FID o token) usando `messaging.send`. */
  static async sendToToken(
    token: string,
    notification: { title: string; body: string },
    data?: PushNotificationPayload['data'],
  ): Promise<{ success: boolean; isTokenInvalid: boolean }> {
    const cleanToken = token?.trim();
    if (!cleanToken || !this.ensureInitialized() || !this.messaging) {
      return { success: false, isTokenInvalid: false };
    }

    try {
      await this.messaging.send(
        this.buildMessage(cleanToken, notification, this.sanitizeData(data)),
      );
      return { success: true, isTokenInvalid: false };
    } catch (error: any) {
      const code = error?.code as string | undefined;
      logger.warn(`Error enviando push individual FCM (${code || 'unknown'})`);
      return {
        success: false,
        isTokenInvalid: this.isTokenInvalidError(code),
      };
    }
  }

  /**
   * Envía una notificación push a múltiples dispositivos (FIDs o tokens) usando `messaging.sendEach`
   * (sin usar `MulticastMessage` ni `sendEachForMulticast`, que están deprecados).
   *
   * - Filtra identificadores vacíos o repetidos.
   * - Envía en lotes de hasta 500 mensajes (límite oficial de FCM).
   * - Reporta identificadores inválidos en `invalidTokens` para desactivarlos en PostgreSQL.
   */
  static async sendToTokens(
    payload: PushNotificationPayload,
  ): Promise<PushSendResult> {
    const uniqueTokens = Array.from(
      new Set(
        payload.tokens
          .map((token) => token.trim())
          .filter((token) => token.length > 0),
      ),
    );

    if (uniqueTokens.length === 0) {
      return { successCount: 0, failureCount: 0, invalidTokens: [] };
    }

    if (!this.ensureInitialized() || !this.messaging) {
      return {
        successCount: 0,
        failureCount: uniqueTokens.length,
        invalidTokens: [],
      };
    }

    const sanitizedData = this.sanitizeData(payload.data);
    let successCount = 0;
    let failureCount = 0;
    const invalidTokens: string[] = [];

    // FCM permite como máximo 500 mensajes por llamada `sendEach`.
    const chunkSize = 500;
    for (let i = 0; i < uniqueTokens.length; i += chunkSize) {
      const tokenChunk = uniqueTokens.slice(i, i + chunkSize);

      const messages: Message[] = tokenChunk.map((target) =>
        this.buildMessage(
          target,
          { title: payload.title, body: payload.body },
          sanitizedData,
        ),
      );

      try {
        const batchResponse: BatchResponse =
          await this.messaging.sendEach(messages);
        successCount += batchResponse.successCount;
        failureCount += batchResponse.failureCount;

        batchResponse.responses.forEach((resp, idx) => {
          if (!resp.success) {
            const code = resp.error?.code;
            if (this.isTokenInvalidError(code)) {
              invalidTokens.push(tokenChunk[idx]);
            } else {
              logger.warn(
                `Fallo parcial al enviar push FCM (${code || 'unknown'})`,
              );
            }
          }
        });
      } catch (error) {
        failureCount += tokenChunk.length;
        logger.error('Error enviando lote FCM con sendEach:', error);
      }
    }

    logger.info(
      `Envío FCM finalizado: ${successCount} enviados, ${failureCount} fallidos, ${invalidTokens.length} inválidos`,
    );

    return {
      successCount,
      failureCount,
      invalidTokens,
    };
  }
}
