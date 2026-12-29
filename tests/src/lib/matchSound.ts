import type { MatchSound } from '../game/mpTypes';
import { fx } from '../game/sound';

/** Play the audio cue for a match event (shared by online rooms and single-player). */
export function playMatchSound(sound: MatchSound) {
  switch (sound) {
    case 'move':
      fx.move();
      break;
    case 'beepLow':
      fx.beep(240, 0.25, 'sawtooth', 0.08, 0, 160);
      break;
    case 'beepHigh':
      fx.beep(500, 0.2, 'triangle', 0.12, 0, 800);
      break;
    case 'boom':
      fx.boom();
      fx.vib([60, 40, 60]);
      break;
    case 'cdTick':
      fx.cd(false);
      break;
    case 'cdGo':
      fx.cd(true);
      break;
    case 'trophy':
      fx.trophy();
      break;
    case 'win':
      fx.win();
      break;
    case 'lose':
      fx.beep(320, 0.6, 'triangle', 0.12, 0, 130);
      break;
    default:
      break; // coinTick / coinOut are played by the coin animation itself
  }
}
