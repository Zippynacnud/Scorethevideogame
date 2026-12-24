import { CARD_TYPE_NAMES, MAX_REQUESTS, type CardType } from '../src/game/types.ts';
import { isValidPlayerColor } from '../src/game/colors.ts';
import type { ClientMessage } from '../src/game/mpTypes.ts';
import { sanitizeModifiers } from '../src/game/modifiers.ts';

const MAX_STR = 64;
const MAX_CARD_IDS = 5;

const isStr = (v: unknown, max = MAX_STR): v is string => typeof v === 'string' && v.length <= max;
const isTeam = (v: unknown): v is 'B' | 'T' => v === 'B' || v === 'T';
const isCardIds = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length <= MAX_CARD_IDS && v.every((n) => Number.isInteger(n));

/**
 * Runtime validation for untrusted WebSocket input. Returns a well-typed message
 * or null if the payload is malformed. Nothing past this point should need to
 * re-check field types.
 */
const isCardType = (v: unknown): v is CardType => typeof v === 'string' && Object.hasOwn(CARD_TYPE_NAMES, v);

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;

  switch (m.type) {
    case 'room:create': {
      if (!isStr(m.name, 200)) return null;
      const color = isValidPlayerColor(m.color) ? m.color : undefined;
      const mods = m.mods && typeof m.mods === 'object' ? sanitizeModifiers(m.mods) : undefined;
      return { type: 'room:create', name: m.name, ...(color ? { color } : undefined), ...(mods ? { mods } : undefined) };
    }
    case 'room:join': {
      if (!isStr(m.code, 16) || !isStr(m.name, 200)) return null;
      if (m.token !== undefined && !isStr(m.token, 128)) return null;
      const color = isValidPlayerColor(m.color) ? m.color : undefined;
      return {
        type: 'room:join',
        code: m.code,
        name: m.name,
        token: m.token as string | undefined,
        ...(color ? { color } : undefined),
      };
    }
    case 'room:leave':
    case 'lobby:start':
    case 'lobby:rematch':
    case 'lobby:backToLobby':
      return { type: m.type };
    case 'lobby:setCpuLevel':
      return isStr(m.cpuId) && (m.dif === 'easy' || m.dif === 'med' || m.dif === 'hard')
        ? { type: m.type, cpuId: m.cpuId, dif: m.dif }
        : null;
    case 'lobby:setName':
      return typeof m.name === 'string' && m.name.length <= 64 ? { type: m.type, name: m.name } : null;
    case 'lobby:switchTeam':
      return isTeam(m.team) ? { type: m.type, team: m.team } : null;
    case 'lobby:setColor':
      return isValidPlayerColor(m.color) ? { type: m.type, color: m.color } : null;
    case 'lobby:addCpu':
      return isTeam(m.team) ? { type: m.type, team: m.team } : null;
    case 'lobby:removeCpu':
      return isStr(m.cpuId) ? { type: m.type, cpuId: m.cpuId } : null;
    case 'lobby:setConfig': {
      const pace = m.pace === 'Live' || m.pace === 'Turns' ? m.pace : undefined;
      const dif = m.dif === 'easy' || m.dif === 'med' || m.dif === 'hard' ? m.dif : undefined;
      const mods = m.mods && typeof m.mods === 'object' ? sanitizeModifiers(m.mods) : undefined;
      return { type: m.type, pace, dif, mods };
    }
    case 'game:dockPick':
      return isStr(m.promptId) && isStr(m.value) ? { type: m.type, promptId: m.promptId, value: m.value } : null;
    case 'game:tilePick':
      return isStr(m.promptId) && isStr(m.tileKey) ? { type: m.type, promptId: m.promptId, tileKey: m.tileKey } : null;
    case 'game:cardPick':
      return isStr(m.promptId) && isCardIds(m.cardIds)
        ? { type: m.type, promptId: m.promptId, cardIds: m.cardIds }
        : null;
    case 'game:request':
      return Array.isArray(m.cardTypes) && m.cardTypes.length <= MAX_REQUESTS && m.cardTypes.every(isCardType)
        ? { type: m.type, cardTypes: m.cardTypes }
        : null;
    case 'game:send':
      return isStr(m.toId) && Number.isInteger(m.cardId)
        ? { type: m.type, toId: m.toId, cardId: m.cardId as number }
        : null;
    case 'game:sendBack':
      return Number.isInteger(m.cardId) ? { type: m.type, cardId: m.cardId as number } : null;
    case 'game:playRunCard':
      if (m.cardId !== undefined && !Number.isInteger(m.cardId)) return null;
      return { type: m.type, ...(m.cardId !== undefined ? { cardId: m.cardId as number } : undefined) };
    case 'game:subsOffer':
    case 'game:subsWant':
      return isCardIds(m.cardIds) ? { type: m.type, cardIds: m.cardIds } : null;
    case 'game:subsReady':
      return typeof m.ready === 'boolean' ? { type: m.type, ready: m.ready } : null;
    case 'game:tradeRespond':
      return isStr(m.promptId) && typeof m.accept === 'boolean' && isCardIds(m.cardIds)
        ? { type: m.type, promptId: m.promptId, accept: m.accept, cardIds: m.cardIds }
        : null;
    default:
      return null;
  }
}
