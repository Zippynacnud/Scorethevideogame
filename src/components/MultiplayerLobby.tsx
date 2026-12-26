import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, Moon, Pencil, Plus, Sun, Vibrate, VibrateOff, Volume2, VolumeX, X } from 'lucide-react';
import { LOGO_SRC } from '../game/assets';
import { activeModNames, type Modifiers } from '../game/modifiers';
import type { RoomLobbyState } from '../game/mpTypes';
import { MAX_PLAYERS, MAX_TEAM, type Difficulty, type Pace, type Team, type ThemeMode } from '../game/types';
import { getInitialName, savePlayerName } from '../lib/ui';
import { ColorPicker } from './ColorPicker';
import { ModifiersModal } from './ModifiersModal';

const LEVEL_NAMES: Record<Difficulty, string> = { easy: 'Easy', med: 'Med', hard: 'Hard' };
const NEXT_LEVEL: Record<Difficulty, Difficulty> = { easy: 'med', med: 'hard', hard: 'easy' };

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
  onSetName: (name: string) => void;
  onSetCpuLevel: (cpuId: string, dif: Difficulty) => void;
  /** Solo play: no invite code, and Back instead of Leave. */
  solo?: boolean;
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
  onSetName,
  onSetCpuLevel,
  solo = false,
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
  const [editing, setEditing] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [name, setName] = useState(getInitialName);
  const [removingIds, setRemovingIds] = useState<string[]>([]);
  const removeTimers = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = removeTimers.current;
    return () => {
      Object.values(timers).forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const handleRemoveCpu = (cpuId: string) => {
    if (removingIds.includes(cpuId)) return;
    setRemovingIds((prev) => [...prev, cpuId]);
    removeTimers.current[cpuId] = window.setTimeout(() => {
      delete removeTimers.current[cpuId];
      onRemoveCpu(cpuId);
      setRemovingIds((prev) => prev.filter((id) => id !== cpuId));
    }, 185);
  };

  const commitName = () => {
    savePlayerName(name.trim());
    onSetName(name.trim());
  };

  const renderTeamCard = (team: Team, title: string) => {
    const members = team === 'B' ? teamB : teamT;
    const isMyTeam = myTeam === team;
    const canJoinTeam = !isMyTeam && (members.length < MAX_TEAM || members.some((m) => !m.human));
    const canAddCpu = isHost && totalPlayers < MAX_PLAYERS && members.length < MAX_TEAM;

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
              ({members.length}/{MAX_TEAM})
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
              className="lobby-member rounded-xl px-3 py-2 text-xs font-bold"
              style={{ background: 'var(--bg)', color: 'var(--ink2)', border: '1px dashed var(--line)' }}
            >
              No players yet
            </div>
          ) : (
            members.map((p) => {
              const removing = removingIds.includes(p.id);
              return (
              <React.Fragment key={p.id}>
              <div
                className={`lobby-member${removing ? ' removing' : ''} rounded-xl px-3 py-2 flex items-center justify-between gap-2`}
                style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
              >
                <button
                  type="button"
                  className="flex flex-1 items-center gap-2 min-w-0 text-left"
                  aria-label={p.id === myId ? 'Edit your name and color' : undefined}
                  disabled={removing || (p.id !== myId && (p.human || !isHost))}
                  onClick={() => {
                    if (p.id === myId) {
                      if (editing) commitName();
                      setEditing(!editing);
                    } else onSetCpuLevel(p.id, NEXT_LEVEL[p.dif || 'med']);
                  }}
                >
                  <span
                    className="inline-block w-3 h-3 rounded-full shrink-0"
                    style={{ background: p.color }}
                  />
                  {!p.human && <Bot size={15} style={{ color: 'var(--ink2)' }} />}
                  <span className="font-extrabold text-sm truncate" style={{ color: 'var(--ink)' }}>
                    {p.id === myId ? name.trim() || 'You' : p.name}
                  </span>
                  {p.id === myId && (
                    <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--blue)' }}>
                      You
                    </span>
                  )}
                  {p.isHost && !solo && (
                    <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--green)' }}>
                      Host
                    </span>
                  )}
                  {p.human && !p.connected && (
                    <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--red)' }}>
                      Offline
                    </span>
                  )}
                  {!p.human && <span className="level-pill">{LEVEL_NAMES[p.dif || 'med']}</span>}
                  {p.id === myId && <Pencil size={13} style={{ color: 'var(--ink2)' }} />}
                </button>
                {!p.human && isHost && (
                  <button
                    type="button"
                    aria-label="Remove CPU"
                    className="p-1 rounded-full"
                    style={{ color: 'var(--ink2)' }}
                    disabled={removing}
                    onClick={() => handleRemoveCpu(p.id)}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              {p.id === myId && editing && (
                <div className="lobby-member flex flex-col gap-2">
                  <input
                    type="text"
                    maxLength={14}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      savePlayerName(e.target.value);
                    }}
                    onBlur={commitName}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    placeholder="Your name"
                    aria-label="Your name"
                    className="name-input"
                  />
                  <ColorPicker value={myColor} onChange={onSetColor} takenColors={takenByHumans} compact />
                </div>
              )}
              </React.Fragment>
              );
            })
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
            {solo ? 'Solo match' : `Room ${lobby.code}`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {!solo && (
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
          )}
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
          {renderTeamCard('B', solo ? (myTeam === 'B' ? 'Your team' : 'Opponents') : 'Team 1')}
          {renderTeamCard('T', solo ? (myTeam === 'T' ? 'Your team' : 'Opponents') : 'Team 2')}
        </div>

        <div
          className="lobby-config mb-auto rounded-2xl p-3 flex flex-col"
          style={{ background: 'var(--panel)', border: '2px solid var(--line)' }}
        >
          <button
            type="button"
            className="settings-row"
            aria-expanded={configOpen}
            onClick={() => setConfigOpen((open) => !open)}
          >
            <span className="settings-row-title">
              <span>Match settings</span>
              <span className={`drawer-caret${configOpen ? ' open' : ''}`} aria-hidden="true" />
            </span>
            <span>
              {lobby.pace} · {modCount ? `${modCount} modifier${modCount > 1 ? 's' : ''}` : 'No modifiers'}
            </span>
          </button>
          <div className={`lobby-settings-drawer${configOpen ? ' open' : ''}`} aria-hidden={!configOpen}>
            <div className="lobby-settings-inner">
              <div className="seg">
                {(['Live', 'Turns'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={!configOpen || !isHost}
                    tabIndex={configOpen ? 0 : -1}
                    className={lobby.pace === v ? 'on' : ''}
                    onClick={() => onSetConfig({ pace: v })}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <div className="seg">
                {[false, true].map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    disabled={!configOpen || !isHost}
                    tabIndex={configOpen ? 0 : -1}
                    className={lobby.mods.soccer === v ? 'on' : ''}
                    onClick={() => onSetConfig({ mods: { ...lobby.mods, soccer: v } })}
                  >
                    {v ? 'Soccer' : 'Classic'}
                  </button>
                ))}
              </div>
              <div className="seg">
                <button
                  type="button"
                  disabled={!configOpen}
                  tabIndex={configOpen ? 0 : -1}
                  onClick={() => setModsOpen(true)}
                >
                  {isHost ? 'Edit modifiers' : 'View modifiers'}
                </button>
              </div>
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
          {solo ? 'Back' : 'Leave Room'}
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
