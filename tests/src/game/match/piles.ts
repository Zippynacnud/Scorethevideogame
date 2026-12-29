import type { Card, Pile, Team } from '../types.ts';
import { pickRandom, shuffle } from '../random.ts';

/**
 * The draw/discard piles. In a 1v1 there is one shared pile ("A"); with a team of two the deck is
 * split between the teams ("B"/"T"). When a deck runs dry every discard is reshuffled and dealt back
 * out ("halftime").
 */
export class Piles {
  private readonly piles: Record<string, Pile>;

  constructor(
    private readonly split: boolean,
    deck: Card[],
    private readonly onHalftime: () => void
  ) {
    this.piles = split
      ? { B: { deck: deck.slice(0, 50), disc: [] }, T: { deck: deck.slice(50), disc: [] } }
      : { A: { deck, disc: [] } };
  }

  private pileFor(team: Team): Pile {
    return this.split ? this.piles[team] : this.piles.A;
  }

  draw(team: Team): Card | undefined {
    const pile = this.pileFor(team);
    if (!pile.deck.length) this.halftime();
    return pile.deck.pop();
  }

  discard(team: Team, card: Card) {
    this.pileFor(team).disc.push(card);
  }

  /** Tie-break draw: from a random non-empty deck, discarded into the drawing team's pile. */
  tieDraw(team: Team): Card {
    let keys = Object.keys(this.piles).filter((k) => this.piles[k].deck.length);
    if (!keys.length) {
      this.halftime();
      keys = Object.keys(this.piles).filter((k) => this.piles[k].deck.length);
    }
    const card = keys.length ? this.piles[pickRandom(keys)].deck.pop() : undefined;
    if (card) this.discard(team, card);
    // Both decks completely empty and nothing to reshuffle: a blank card keeps the game moving.
    return card || { id: -999, t: 'run', r: 0 };
  }

  private halftime() {
    const keys = Object.keys(this.piles);
    let all: Card[] = [];
    for (const k of keys) {
      all = all.concat(this.piles[k].disc);
      this.piles[k].disc = [];
    }
    shuffle(all);
    keys.forEach((k, i) => {
      this.piles[k].deck = this.piles[k].deck.concat(all.filter((_, j) => j % keys.length === i));
    });
    this.onHalftime();
  }
}
