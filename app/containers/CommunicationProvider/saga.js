/**
 * CommunicationProvider saga consumes and emits events from/to
 * the hackchat-engine
 */

import { eventChannel } from 'redux-saga';
import {
  take,
  call,
  put,
  takeLatest,
  takeEvery,
  select,
  delay,
} from 'redux-saga/effects';
import { pushNotification } from 'utils/NotificationService';

import { Client } from 'hackchat-engine';

import { showToast } from 'containers/ToastNotifier/actions';

import {
  CONNECTION_ERROR,
  CONNECTED,
  SESSION_READY,
  START_JOIN,
  LEAVE_CHANNEL,
  CHANGE_COLOR,
  ENABLE_CAPTCHA,
  DISABLE_CAPTCHA,
  LOCK_CHANNEL,
  UNLOCK_CHANNEL,
  INVITE_USER,
  IGNORE_USER,
  UNIGNORE_USER,
  KICK_USER,
  BAN_USER,
  MUTE_USER,
  UNMUTE_USER,
  SEND_CHAT,
  JOINED_CHANNEL,
  USER_JOINED,
  USER_LEFT,
  USER_UPDATE,
  WARNING,
  GOT_CAPTCHA,
  INFORMATION,
  EMOTE,
  INVITE,
  WHISPER,
  MESSAGE,
  PUB_CHANS,
  HACK_ATTEMPT,
  NEW_TX_REQUEST,
  UPDATE_MSG,
  SESSION_LS,
  GOT_PASSWORD_REQ,
  CHANGE_USERNAME,
  LOGOUT,
} from './constants';

import {
  SET_ACCOUNT,
  SIGN_MESSAGE_SUCCESS,
  SIGN_MESSAGE_FAILURE,
  INCOMING_SIGN_REQUEST,
  DISCONNECT_WALLET,
} from 'containers/WalletLayer/constants';
import {
  setPendingSignRequest,
  signMessageRequest,
} from 'containers/WalletLayer/actions';

import { setUsername } from 'containers/SettingsPage/actions';
import { WSPATH_LSLABEL, SET_WSPATH } from 'containers/SettingsPage/constants';

const savedWsPath = JSON.parse(localStorage.getItem(WSPATH_LSLABEL));
const initialGateway =
  savedWsPath && savedWsPath.trim() !== ''
    ? savedWsPath
    : 'wss://hack.chat/chat-ws';

const hcClient = new Client({
  isBot: false,
  session: JSON.parse(localStorage.getItem(SESSION_LS)) || false,
  ws: {
    gateway: initialGateway,
  },
});

window.hcClient = hcClient;

// SIW state: 'idle' | 'requesting' | 'signing' | 'submitting' | 'verified'
let siwState = 'idle';
let connectedAccount = null; // { name, address }
let verifiedWalletAddress = null;
let pendingSignature = null; // { signature, signedMessage }

const isSocketReadyForWallet = () => {
  const ws = hcClient.ws?.connection?.ws;
  const isOpen = Boolean(ws && ws.readyState === 1);
  const hasChannels = Boolean(
    hcClient.myUser &&
    hcClient.myUser.channels &&
    hcClient.myUser.channels.size > 0,
  );
  return isOpen && hasChannels;
};

const syncWalletWithServer = () => {
  if (!isSocketReadyForWallet()) {
    return;
  }

  if (siwState === 'submitting' && pendingSignature) {
    const { signature, signedMessage } = pendingSignature;
    pendingSignature = null;
    hcClient.sendSignature(signature, signedMessage);
    return;
  }

  if (!connectedAccount) {
    return;
  }

  if (verifiedWalletAddress === connectedAccount.address) {
    siwState = 'verified';
    return;
  }

  if (siwState === 'idle') {
    siwState = 'requesting';
    hcClient.requestSiw(connectedAccount.name, connectedAccount.address);
  }
};

let cachedUsernameForRegex = null;
let mentionRegex = null;
const escapeRegExp = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function* handleIncomingSignRequest(action) {
  const { wallet, message } = action;
  siwState = 'signing';

  const isMobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent,
    );

  if (isMobile) {
    yield put(setPendingSignRequest({ wallet, message }));
  } else {
    yield put(signMessageRequest(wallet, message));
  }
}

function initWebsocket() {
  return eventChannel((emitter) => {
    const onError = () => {
      if (siwState === 'requesting') {
        siwState = 'idle';
      }

      return emitter({ type: CONNECTION_ERROR, data: {} });
    };

    const onConnected = () => {
      hcClient.getChannels();
      return emitter({ type: CONNECTED, data: {} });
    };

    const onChannelJoined = (payload) => {
      let userList = Object.create(null);
      payload.users.forEach((userData) => {
        const userRecord = hcClient.users.get(userData.userid);

        userList[userData.userid] = {
          blocked: userRecord ? userRecord.blocked : false,
          isBot: userData.isBot || false,
          mine: userData.isme === true,
          nickColor: userData.color || false,
          online: true,
          permissionLevel: userData.level || false,
          userhash: userData.hash || '',
          userid: userData.userid,
          userlevel: userData.uType || 'user',
          username: userData.nick || 'anonymous',
          usertrip: userData.trip || '',
          flair: userData.flair || '',
          effect: userData.effect || 0,
        };
      });

      emitter({
        type: JOINED_CHANNEL,
        data: {
          channel: payload.channel,
          users: userList,
        },
      });

      if (hcClient.myUser && hcClient.myUser.username) {
        setTimeout(() => {
          emitter(setUsername(hcClient.myUser.username, false));
        }, 0);
      }
    };

    const onUserJoined = (payload) =>
      emitter({
        type: USER_JOINED,
        channel: payload.channel,
        user: {
          blocked: payload.blocked,
          isBot: payload.isBot,
          mine: payload.mine,
          nickColor: payload.nickColor,
          online: payload.online,
          permissionLevel: payload.permissionLevel,
          userhash: payload.userhash,
          userid: payload.userid,
          userlevel: payload.userlevel,
          username: payload.username,
          usertrip: payload.usertrip,
          flair: payload.flair,
          effect: payload.effect,
        },
      });

    const onUserLeft = (payload) =>
      emitter({
        type: USER_LEFT,
        channel: payload.channel,
        user: {
          blocked: payload.user.blocked,
          isBot: payload.user.isBot,
          mine: payload.user.mine,
          nickColor: payload.user.nickColor,
          online: payload.user.online,
          permissionLevel: payload.user.permissionLevel,
          userhash: payload.user.userhash,
          userid: payload.user.userid,
          userlevel: payload.user.userlevel,
          username: payload.user.username,
          usertrip: payload.user.usertrip,
          flair: payload.user.flair,
          effect: payload.user.effect,
        },
      });

    const onUserUpdate = (payload) => {
      if (payload.mine) {
        emitter(setUsername(payload.username, false));
      }

      return emitter({
        type: USER_UPDATE,
        channel: payload.channel,
        userid: payload.userid,
        user: {
          blocked: payload.blocked,
          isBot: payload.isBot,
          mine: payload.mine,
          nickColor: payload.nickColor,
          online: payload.online,
          permissionLevel: payload.permissionLevel,
          userhash: payload.userhash,
          userid: payload.userid,
          userlevel: payload.userlevel,
          username: payload.username,
          usertrip: payload.usertrip,
          flair: payload.flair,
          effect: payload.effect,
        },
      });
    };

    const onWarning = (payload) =>
      emitter({
        type: WARNING,
        data: {
          channel: payload.channel,
          id: payload.id,
          text: payload.text,
          args: payload.args,
        },
      });

    const onGotCaptcha = (payload) =>
      emitter({
        type: GOT_CAPTCHA,
        data: {
          channel: payload.channel,
          text: payload.text,
        },
      });

    const onInformation = (payload) =>
      emitter({
        type: INFORMATION,
        data: {
          channel: payload.channel,
          text: payload.text,
          id: payload.id,
          args: payload.args,
        },
      });

    const onEmote = (payload) => {
      if (payload.user && payload.user.blocked) return;

      return emitter({
        type: EMOTE,
        data: {
          channel: payload.channel,
          content: payload.content,
        },
        user: {
          blocked: payload.user.blocked,
          isBot: payload.user.isBot,
          mine: payload.user.mine,
          nickColor: payload.user.nickColor,
          online: payload.user.online,
          permissionLevel: payload.user.permissionLevel,
          userhash: payload.user.userhash,
          userid: payload.user.userid,
          userlevel: payload.user.userlevel,
          username: payload.user.username,
          usertrip: payload.user.usertrip,
          flair: payload.user.flair,
          effect: payload.user.effect,
        },
      });
    };

    const onInvite = (payload) => {
      if (payload.from && payload.from.blocked) return;

      return emitter({
        type: INVITE,
        data: {
          channel: payload.channel,
          targetChannel: payload.targetChannel,
          fromMe: payload.fromMe,
          to: {
            nickColor: payload.to.nickColor,
            userid: payload.to.userid,
            username: payload.to.username,
            usertrip: payload.to.usertrip,
          },
          from: {
            nickColor: payload.from.nickColor,
            userid: payload.from.userid,
            username: payload.from.username,
            usertrip: payload.from.usertrip,
          },
        },
      });
    };

    const onWhisper = (payload) => {
      if (payload.from && payload.from.blocked) return;

      return emitter({
        type: WHISPER,
        channel: payload.channel,
        data: {
          content: payload.content,
          from: {
            blocked: payload.from.blocked,
            isBot: payload.from.isBot,
            mine: payload.from.mine,
            nickColor: payload.from.nickColor,
            online: payload.from.online,
            permissionLevel: payload.from.permissionLevel,
            userhash: payload.from.userhash,
            userid: payload.from.userid,
            userlevel: payload.from.userlevel,
            username: payload.from.username,
            usertrip: payload.from.usertrip,
            flair: payload.from.flair,
            effect: payload.from.effect,
          },
          fromMe: payload.fromMe,
          to: {
            blocked: payload.to.blocked,
            isBot: payload.to.isBot,
            mine: payload.to.mine,
            nickColor: payload.to.nickColor,
            online: payload.to.online,
            permissionLevel: payload.to.permissionLevel,
            userhash: payload.to.userhash,
            userid: payload.to.userid,
            userlevel: payload.to.userlevel,
            username: payload.to.username,
            usertrip: payload.to.usertrip,
            flair: payload.to.flair,
            effect: payload.to.effect,
          },
        },
      });
    };

    const onMessage = (payload) => {
      if (payload.user && payload.user.blocked) return;

      return emitter({
        type: MESSAGE,
        data: {
          channel: payload.channel || hcClient.channel,
          userid: payload.user.userid,
          name: payload.user.name,
          content: payload.content,
          id: payload.id || 0,
        },
        user: {
          blocked: payload.user.blocked,
          isBot: payload.user.isBot,
          mine: payload.user.userid === hcClient.myUser.userid,
          nickColor: payload.user.nickColor,
          online: payload.user.online,
          permissionLevel: payload.user.permissionLevel,
          userhash: payload.user.userhash,
          userid: payload.user.userid,
          userlevel: payload.user.userlevel,
          username: payload.user.username,
          usertrip: payload.user.usertrip,
          flair: payload.user.flair,
          effect: payload.user.effect,
        },
      });
    };

    const onPublicChannels = (payload) =>
      emitter({
        type: PUB_CHANS,
        list: payload.list,
      });

    const onHackAttempt = (payload) => {
      if (payload.from && payload.from.blocked) return;

      return emitter({
        type: HACK_ATTEMPT,
        data: {
          channel: payload.channel,
          from: {
            nickColor: payload.from.nickColor,
            flair: payload.from.flair,
            effect: payload.from.effect,
            userid: payload.from.userid,
            username: payload.from.username,
            usertrip: payload.from.usertrip,
          },
          url: payload.lib,
        },
      });
    };

    const onSignMessage = (payload) =>
      emitter({
        type: INCOMING_SIGN_REQUEST,
        wallet: payload.wallet,
        message: payload.message,
      });

    const onSignTransaction = (payload) => {
      if (payload.from && payload.from.blocked) return;

      return emitter({
        type: NEW_TX_REQUEST,
        tx: payload.tx,
        tx_type: payload.type,
        channel: payload.channel,
        from: payload.from,
        imageUrl: payload.imageUrl,
      });
    };

    const onUpdateMessage = (payload) => {
      if (payload.user && payload.user.blocked) return;

      return emitter({
        type: UPDATE_MSG,
        channel: payload.channel,
        customId: payload.customId,
        mode: payload.mode,
        text: payload.text,
        userid: payload.user.userid,
      });
    };

    const onSession = (payload) =>
      emitter({
        type: SESSION_READY,
        data: {
          restored: payload.restored,
          token: payload.token,
          channels: payload.channels,
          wallet: payload.wallet,
        },
      });

    const onGotPasswordReq = (payload) =>
      emitter({
        type: GOT_PASSWORD_REQ,
        data: {
          channel: payload.channel,
        },
      });

    hcClient.on('error', onError);
    hcClient.on('reconnecting', onError);
    hcClient.on('connected', onConnected);
    hcClient.on('session', onSession);
    hcClient.on('channelJoined', onChannelJoined);
    hcClient.on('userJoined', onUserJoined);
    hcClient.on('userLeft', onUserLeft);
    hcClient.on('userUpdate', onUserUpdate);
    hcClient.on('warning', onWarning);
    hcClient.on('gotCaptcha', onGotCaptcha);
    hcClient.on('information', onInformation);
    hcClient.on('emote', onEmote);
    hcClient.on('invite', onInvite);
    hcClient.on('whisper', onWhisper);
    hcClient.on('message', onMessage);
    hcClient.on('publicchannels', onPublicChannels);
    hcClient.on('hackAttempt', onHackAttempt);
    hcClient.on('signMessage', onSignMessage);
    hcClient.on('signTransaction', onSignTransaction);
    hcClient.on('updateMessage', onUpdateMessage);
    hcClient.on('gotPasswordReq', onGotPasswordReq);

    return () => {
      hcClient.removeListener('error', onError);
      hcClient.removeListener('reconnecting', onError);
      hcClient.removeListener('connected', onConnected);
      hcClient.removeListener('session', onSession);
      hcClient.removeListener('channelJoined', onChannelJoined);
      hcClient.removeListener('userJoined', onUserJoined);
      hcClient.removeListener('userLeft', onUserLeft);
      hcClient.removeListener('userUpdate', onUserUpdate);
      hcClient.removeListener('warning', onWarning);
      hcClient.removeListener('gotCaptcha', onGotCaptcha);
      hcClient.removeListener('information', onInformation);
      hcClient.removeListener('emote', onEmote);
      hcClient.removeListener('invite', onInvite);
      hcClient.removeListener('whisper', onWhisper);
      hcClient.removeListener('message', onMessage);
      hcClient.removeListener('publicchannels', onPublicChannels);
      hcClient.removeListener('hackAttempt', onHackAttempt);
      hcClient.removeListener('signMessage', onSignMessage);
      hcClient.removeListener('signTransaction', onSignTransaction);
      hcClient.removeListener('updateMessage', onUpdateMessage);
      hcClient.removeListener('gotPasswordReq', onGotPasswordReq);
    };
  });
}

export default function* communicationProviderSaga() {
  const client = yield call(initWebsocket);

  if (initialGateway !== 'wss://hack.chat/chat-ws') {
    yield put({ type: SET_WSPATH, wsPath: initialGateway });
  }

  yield takeLatest(START_JOIN, (action) => {
    hcClient.join(
      action.username,
      action.password,
      action.channel,
      action.color,
    );
  });

  yield takeLatest(LEAVE_CHANNEL, (action) => {
    hcClient.leave(action.channel);

    const currentUrlChannel = window.location.search.substring(1);
    if (currentUrlChannel === action.channel) {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new Event('popstate'));
    }
  });

  yield takeEvery(SEND_CHAT, (action) =>
    hcClient.say(action.channel, action.message),
  );

  yield takeLatest(CHANGE_COLOR, (action) =>
    hcClient.changeColor(action.color, action.channel),
  );

  yield takeLatest(ENABLE_CAPTCHA, (action) =>
    hcClient.enableCaptcha(action.channel),
  );

  yield takeEvery(CHANGE_USERNAME, (action) => {
    if (!hcClient || !hcClient.myUser) return;
    //if (hcClient.myUser) {
    hcClient.myUser.changeUsername(action.username);
    //}
  });

  yield takeLatest(DISABLE_CAPTCHA, (action) =>
    hcClient.disableCaptcha(action.channel),
  );

  yield takeLatest(LOCK_CHANNEL, (action) =>
    hcClient.lockChannel(action.channel),
  );

  yield takeLatest(UNLOCK_CHANNEL, (action) =>
    hcClient.unlockChannel(action.channel),
  );

  // User Actions
  yield takeLatest(INVITE_USER, (action) => {
    const targetUser = hcClient.users.get(action.userid);
    if (targetUser) targetUser.sendInvite(action.channel);
  });

  yield takeLatest(IGNORE_USER, (action) => {
    const targetUser = hcClient.users.get(action.userid);
    if (targetUser) targetUser.blocked = true;
  });

  yield takeLatest(UNIGNORE_USER, (action) => {
    const targetUser = hcClient.users.get(action.userid);
    if (targetUser) targetUser.blocked = false;
  });

  yield takeLatest(KICK_USER, (action) => {
    const targetUser = hcClient.users.get(action.user);
    if (targetUser) targetUser.kick(action.channel);
  });

  yield takeLatest(BAN_USER, (action) => {
    const targetUser = hcClient.users.get(action.user);
    if (targetUser) targetUser.ban(action.channel);
  });

  yield takeLatest(MUTE_USER, (action) => {
    const targetUser = hcClient.users.get(action.user);
    if (targetUser) targetUser.mute(action.channel);
  });

  yield takeLatest(UNMUTE_USER, (action) => {
    const targetUser = hcClient.users.get(action.user);
    if (targetUser) targetUser.unmute(action.channel);
  });

  yield takeLatest(SET_ACCOUNT, (action) => {
    const nextAccount = action.account;
    if (!nextAccount || !nextAccount.address) return;

    if (
      connectedAccount &&
      connectedAccount.address === nextAccount.address &&
      siwState !== 'idle'
    ) {
      return;
    }

    connectedAccount = {
      name: nextAccount.name,
      address: nextAccount.address,
    };

    if (verifiedWalletAddress === nextAccount.address) {
      siwState = 'verified';
      pendingSignature = null;
      return;
    }

    siwState = 'idle';
    pendingSignature = null;
    syncWalletWithServer();
  });

  yield takeLatest(SIGN_MESSAGE_SUCCESS, (action) => {
    if (siwState !== 'signing' && siwState !== 'requesting') return;

    siwState = 'submitting';
    pendingSignature = {
      signature: action.signature,
      signedMessage: action.signedMessage,
    };

    syncWalletWithServer();
  });

  yield takeLatest(SIGN_MESSAGE_FAILURE, () => {
    siwState = 'idle';
    connectedAccount = null;
    pendingSignature = null;
  });

  yield takeLatest(DISCONNECT_WALLET, () => {
    siwState = 'idle';
    connectedAccount = null;
    verifiedWalletAddress = null;
    pendingSignature = null;
    hcClient.disconnectWallet();
  });

  yield takeLatest(INCOMING_SIGN_REQUEST, handleIncomingSignRequest);

  yield takeEvery([MESSAGE, WHISPER, INVITE], function* (action) {
    const payload = action.data || action.user || {};
    const actionChannel = payload.channel || action.channel;

    const state = yield select();
    const { notifyEnabled } = state.settings;

    const usersArray = Array.from(hcClient.users.values());
    const currentUser = usersArray.find((user) => user.mine);
    const username = currentUser ? currentUser.username : null;

    const activeChannel = state.communicationProvider?.channel;

    if (!notifyEnabled || !username) return;

    if (username !== cachedUsernameForRegex) {
      cachedUsernameForRegex = username;
      mentionRegex = new RegExp(`(?:^|\\s)@${escapeRegExp(username)}(?!\\w)`);
    }

    const isFocused = document.hasFocus();
    const isCurrentChannel = activeChannel === actionChannel;

    if (isFocused && isCurrentChannel) return;
    if (payload.fromMe || (action.user && action.user.mine)) return;

    if (action.user?.blocked || payload.from?.blocked) return;

    let shouldNotify = false;
    let title = '';
    let body = '';

    const messageContent = payload.content;
    const senderName =
      payload.name || (payload.from && payload.from.username) || payload.from;

    if (action.type === MESSAGE && mentionRegex.test(messageContent)) {
      shouldNotify = true;
      title = `💬 ?${actionChannel}`;
      body = `${senderName}: ${messageContent}`;
    } else if (action.type === WHISPER) {
      shouldNotify = true;
      title = `✉️ @${senderName}`;
      body = messageContent || payload.text;
    } else if (action.type === INVITE) {
      shouldNotify = true;
      title = `🤝 ${senderName}`;
      body = `👉 ?${payload.targetChannel || actionChannel}`;
    }

    if (shouldNotify) {
      pushNotification(title, body, true, actionChannel).catch((err) => {
        // eslint-disable-next-line no-console
        console.error('Notification error:', err);
      });
    }
  });

  yield takeLatest(SET_WSPATH, function* (action) {
    yield delay(1500);

    const newPath =
      action.wsPath && action.wsPath.trim() !== ''
        ? action.wsPath
        : 'wss://hack.chat/chat-ws';

    if (hcClient.options.ws.gateway !== newPath) {
      hcClient.options.ws.gateway = newPath;

      if (hcClient.ws && hcClient.ws.connection) {
        hcClient.ws.connection.gateway = newPath;

        if (hcClient.ws.connection.ws) {
          hcClient.ws.connection.ws.close();
        }
      } else if (hcClient.ws) {
        hcClient.ws.connect(newPath);
      }
    }
  });

  yield takeLatest(LOGOUT, () => {
    localStorage.removeItem(SESSION_LS);

    if (hcClient.ws && hcClient.ws.connection && hcClient.ws.connection.ws) {
      hcClient.ws.connection.ws.close();
    }

    window.location.reload();
  });

  while (true) {
    const action = yield take(client);

    try {
      yield put(action);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Saga error caught during engine event dispatch:', err);
    }

    if (
      (action.type === WARNING || action.type === INFORMATION) &&
      action.data &&
      action.data.channel === false
    ) {
      yield put(
        showToast(
          action.data.text,
          action.type === WARNING ? 'error' : 'info',
          action.data.id,
          action.data.args || {},
        ),
      );
    }

    if (action.type === SESSION_READY) {
      if (typeof action.data.wallet !== 'undefined') {
        verifiedWalletAddress = action.data.wallet || null;

        if (
          verifiedWalletAddress &&
          connectedAccount &&
          connectedAccount.address === verifiedWalletAddress
        ) {
          siwState = 'verified';
          pendingSignature = null;
        } else if (!verifiedWalletAddress && siwState === 'verified') {
          siwState = 'idle';
        }
      }

      if (action.data.restored === true) {
        const currentUrlChannel = window.location.search.substring(1);
        const activeChannels = action.data.channels || [];

        if (currentUrlChannel && !activeChannels.includes(currentUrlChannel)) {
          window.history.replaceState(null, '', '/');
          window.dispatchEvent(new Event('popstate'));
        }
      }

      syncWalletWithServer();
    }

    if (action.type === JOINED_CHANNEL) {
      syncWalletWithServer();
    }
  }
}
