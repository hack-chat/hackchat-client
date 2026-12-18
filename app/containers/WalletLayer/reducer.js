/**
 * WalletLayer reducer exports
 */

import { produce } from 'immer';
import { SESSION_READY } from 'containers/CommunicationProvider/constants';
import {
  REMOVE_WALLET,
  PAYMENT_SENT,
  WALLETS_SETTLED,
  CONNECT_SUCCESS,
  DISCONNECT_SUCCESS,
  WAITING_ON_WALLET,
  SET_ACCOUNT,
  SET_AUTH_TOKEN,
  SET_PENDING_SIGN_REQUEST,
  SIGN_MESSAGE_REQUEST,
  SIGN_MESSAGE_FAILURE,
} from './constants';

export const initialState = {
  connectedTo: false,
  connectedAccount: false,
  verifiedWallet: false,
  uiWallets: [],
  recentPayments: [],
  waitingOnWallet: false,
  authToken: null,
  pendingSignRequest: false,
};

const walletLayerReducer = (state = initialState, action) =>
  produce(state, (draft) => {
    switch (action.type) {
      case WAITING_ON_WALLET:
        draft.waitingOnWallet = action.waiting;
        break;
      case CONNECT_SUCCESS:
        draft.connectedTo = action.wallet;
        break;
      case DISCONNECT_SUCCESS:
        draft.connectedTo = false;
        draft.connectedAccount = false;
        draft.verifiedWallet = false;
        draft.pendingSignRequest = false;
        draft.waitingOnWallet = false;
        break;
      case WALLETS_SETTLED:
        draft.uiWallets = action.wallets;
        break;
      case REMOVE_WALLET:
        draft.uiWallets = draft.uiWallets.filter(
          (w) => w.name !== action.wallet.name,
        );
        break;
      case PAYMENT_SENT:
        draft.recentPayments.push(action.signature || action.details);
        break;
      case SET_ACCOUNT:
        draft.connectedAccount = action.account;
        break;
      case SET_AUTH_TOKEN:
        draft.authToken = action.token;
        break;
      case SET_PENDING_SIGN_REQUEST:
        draft.pendingSignRequest = action.payload;
        break;
      case SIGN_MESSAGE_REQUEST:
        draft.pendingSignRequest = false;
        break;
      case SIGN_MESSAGE_FAILURE:
        draft.pendingSignRequest = false;
        draft.waitingOnWallet = false;
        break;
      case SESSION_READY:
        if (action.data && typeof action.data.wallet !== 'undefined') {
          draft.verifiedWallet = action.data.wallet || false;
          if (action.data.wallet) {
            draft.pendingSignRequest = false;
          }
        }
        break;
      default:
        break;
    }
  });

export default walletLayerReducer;
