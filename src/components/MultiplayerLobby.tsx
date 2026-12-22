import React, { useState } from 'react';
import { Bot, Check, Copy, Moon, Plus, Sun, Vibrate, VibrateOff, Volume2, VolumeX, X } from 'lucide-react';
import { LOGO_SRC } from '../game/assets';
import { activeModNames, type Modifiers } from '../game/modifiers';
import type { RoomLobbyState } from '../game/mpTypes';
import type { Difficulty, Pace, Team, ThemeMode } from '../game/types';
import { ColorPicker } from './ColorPicker';
import { ModifiersModal } from './ModifiersModal';

interface MultiplayerLobbyProps {
  lobby: RoomLobbyState;
  myId: string;
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  copied: boolean;
  errorMsg: string | null;
  onCopyLink: () => void;
  onSwitchTeam: (team: Team) => void;
  onSetColor: (color: string) => void;
  onAddCpu: (team: Team) => void;
  onRemoveCpu: (cpuId: string) => void;
  onSetConfig: (cfg: { pace?: Pace; dif?: Difficulty; mods?: Modifiers }) => void;
  onStart: () => void;
  onLeave: () => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleHaptic: () => void;
}

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  lobby,
  myId,
  theme,
  soundOn,
  hapticOn,
  copied,
  errorMsg,
  onCopyLink,
  onSwitchTeam,
  onSetColor,
  onAddCpu,
  onRemoveCpu,
  onSetConfig,
  onStart,
  onLeave,
  onToggleTheme,
  onToggleSound,
  onToggleHaptic,
}) => {
  const isHost = lobby.hostId === myId;
  const [modsOpen, setModsOpen] = useState(false);
  const modCount = activeModNames(lobby.mods).length;
  const me = lobby.players.find((p) => p.id === myId);
  const myTeam = me?.team || 'B';
  const myColor = me?.color || '#38b6ff';
  const takenByHumans = lobby.players.filter((p) => p.id !== myId && p.human).map((p) => p.color);
  const totalPlayers = lobby.players.length;
  const teamB = lobby.players.filter((p) => p.team === 'B');
  const teamT = lobby.players.filter((p) => p.team === 'T');
  const canStart = teamB.length >= 1 && teamT.length >= 1;
  const hasCpus = lobby.players.some((p) => !p.human);

  const renderTeamCard = (team: Team, title: string) => {
    const members = team === 'B' ? teamB : teamT;
    const isMyTeam = myTeam === team;
    const canJoinTeam = !isMyTeam && (members.length < 2 || members.some((m) => !m.human));
    const canAddCpu = isHost && totalPlayers < 4 && members.length < 2;

    return (
      <div
        className="rounded-2xl p-3 flex flex-col gap-2"
        style={{ background: 'var(--panel)', border: '2px solid var(--line)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm uppercase tracking-wider" style={{ color: 'var(--ink)' }}>
              {title}
            </span>
            <span className="text-xs font-extrabold" style={{ color: 'var(--ink2)' }}>
              ({members.length}/2)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {canJoinTeam && (
              <button
                type="button"
                className="pill"
                style={{ padding: '2px 10px', fontSize: 12 }}
                onClick={() => onSwitchTeam(team)}
              >
                Join side
              </button>
            )}
            {canAddCpu && (
              <button
                type="button"
                className="pill gap-1"
                style={{ padding: '2px 9px', fontSize: 12 }}
                onClick={() => onAddCpu(team)}
              >
                <Plus size={13} />
                <span>CPU</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          {members.length === 0 ? (
            <div
              className="rounded-xl px-3 py-2 text-xs font-bold"
              style={{ background: 'var(--bg)', color: 'var(--ink2)', border: '1px dashed var(--line)' }}
            >
              No players yet
            </div>
          ) : (
            members.map((p) => (
              <div
                key={p.id}
                className="rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="inline-block w-3 h-3 rounded-full shrink-0"
                    style={{ background: p.color }}
                  />
                  {!p.human && <Bot size={15} style={{ color: 'var(--ink2)' }} />}
                  <span className="font-extrabold text-sm truncate" style={{ color: 'var(--ink)' }}>
                    {p.name}
                  </span>
                  {p.id === myId && (
                    <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--blue)' }}>
                      You
                    </span>
                  )}
                  {p.isHost && (
                    <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--green)' }}>
                      Host
                    </span>
                  )}
                  {p.human && !p.connected && (
                    <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--red)' }}>
                      Offline
                    </span>
                  )}
                </div>
                {!p.human && isHost && (
                  <button
                    type="button"
                    aria-label="Remove CPU"
                    className="p-1 rounded-full"
                    style={{ color: 'var(--ink2)' }}
                    onClick={() => onRemoveCpu(p.id)}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="app-shell lobby-shell justify-between py-4">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <img src={LOGO_SRC} alt="Score" className="brand-logo" />
          <span className="font-extrabold text-xl tracking-tight" style={{ color: 'var(--ink)' }}>
            Room {lobby.code}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="pill gap-1"
            onClick={onCopyLink}
            aria-label="Copy room link"
            style={{ padding: '4px 10px' }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? 'Copied' : 'Invite'}</span>
          </button>
          <button
            type="button"
            className="pill"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            style={{ padding: '4px 9px' }}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className="pill"
            data-no-tap-haptic="1"
            onClick={onToggleHaptic}
            aria-label={hapticOn ? 'Turn off haptic feedback' : 'Turn on haptic feedback'}
            title={hapticOn ? 'Haptics On' : 'Haptics Off'}
            style={{ padding: '4px 9px' }}
          >
            {hapticOn ? <Vibrate size={15} /> : <VibrateOff size={15} />}
          </button>
          <button
            type="button"
            className="pill"
            onClick={onToggleSound}
            aria-label={soundOn ? 'Mute sound' : 'Unmute sound'}
            style={{ padding: '4px 9px' }}
          >
            {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        </div>
      </header>

      <main className="lobby-main flex-1 flex flex-col gap-2.5 min-h-0 overflow-auto py-2">
        <div className="lobby-teams mt-auto flex flex-col gap-2.5">
          {renderTeamCard('B', 'Team 1')}
          {renderTeamCard('T', 'Team 2')}
        </div>

        <div
          className="lobby-config mb-auto rounded-2xl p-3 flex flex-col gap-2"
          style={{ background: 'var(--panel)', border: '2px solid var(--line)' }}
        >
          <div>
            <span className="sheet-label" style={{ marginTop: 0 }}>
              Your color
            </span>
            <ColorPicker value={myColor} onChange={onSetColor} takenColors={takenByHumans} compact />
          </div>

          <div>
            <span className="sheet-label" style={{ marginTop: 2 }}>
              Pace
            </span>
            <div className="seg">
              {(['Live', 'Turns'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={!isHost}
                  className={lobby.pace === v ? 'on' : ''}
                  style={!isHost ? { opacity: lobby.pace === v ? 1 : 0.55, cursor: 'default' } : undefined}
                  onClick={() => isHost && onSetConfig({ pace: v })}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {hasCpus && (
            <div>
              <span className="sheet-label" style={{ marginTop: 2 }}>
                CPU level
              </span>
              <div className="seg">
                {(['easy', 'med', 'hard'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={!isHost}
                    className={lobby.dif === v ? 'on' : ''}
                    style={!isHost ? { opacity: lobby.dif === v ? 1 : 0.55, cursor: 'default' } : undefined}
                    onClick={() => isHost && onSetConfig({ dif: v })}
                  >
                    {v === 'easy' ? 'Easy' : v === 'med' ? 'Med' : 'Hard'}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <span className="sheet-label" style={{ marginTop: 2 }}>
              Modifiers
            </span>
            <div className="seg">
              <button type="button" className={modCount ? 'on' : ''} onClick={() => setModsOpen(true)}>
                {isHost ? (modCount ? `${modCount} on · Edit` : 'Off · Edit') : modCount ? `${modCount} on · View` : 'Off'}
              </button>
            </div>
          </div>

          {errorMsg && (
            <p className="m-0 text-xs font-extrabold" style={{ color: 'var(--red)' }}>
              {errorMsg}
            </p>
          )}
        </div>
      </main>

      <div className="lobby-actions flex flex-col gap-2">
        {isHost ? (
          <button
            type="button"
            className="flip w-full"
            style={{ minHeight: 50, fontSize: 19 }}
            disabled={!canStart}
            onClick={onStart}
          >
            {canStart ? 'Start Match' : 'Need players on both teams'}
          </button>
        ) : (
          <div
            className="lobby-wait rounded-2xl py-3 px-4 text-center text-sm font-extrabold uppercase tracking-wider"
            style={{ background: 'var(--panel)', border: '2px solid var(--line)', color: 'var(--ink2)' }}
          >
            Waiting for host to start…
          </div>
        )}
        <button
          type="button"
          className="flip alt w-full"
          style={{ minHeight: 44, fontSize: 15 }}
          onClick={onLeave}
        >
          Leave Room
        </button>
      </div>

      {modsOpen && (
        <ModifiersModal
          mods={lobby.mods}
          readOnly={!isHost}
          live={lobby.pace === 'Live'}
          onChange={(next) => onSetConfig({ mods: next })}
          onClose={() => setModsOpen(false)}
        />
      )}
    </div>
  );
};
