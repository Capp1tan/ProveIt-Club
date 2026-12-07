import { defineFunction, secret } from '@aws-amplify/backend';

const isPreviewBranch = Boolean(process.env.AWS_BRANCH && process.env.AWS_BRANCH !== 'main');
const qrPosId = process.env.MERCADOPAGO_QR_POS_ID;
export const createTournament = defineFunction({
  name: 'create-tournament',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
  environment: isPreviewBranch
    ? { MERCADOPAGO_MODE: 'preview' }
    : {
        MERCADOPAGO_MODE: 'live',
        MERCADOPAGO_ACCESS_TOKEN: secret('MERCADOPAGO_PRODUCTION_ACCESS_TOKEN'),
        ...(qrPosId ? {
          MERCADOPAGO_QR_POS_ID: qrPosId,
          MERCADOPAGO_QR_ACCESS_TOKEN: secret('MERCADOPAGO_QR_PRODUCTION_ACCESS_TOKEN'),
        } : {}),
      },
});


