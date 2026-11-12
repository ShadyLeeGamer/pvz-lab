// The text the plants' side reads, checked against real states captured from the game (test/fixtures).
import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/game-client.ts";
import { summarizePlants } from "../../src/plants/summary.ts";
import { fixture } from "../fixtures/fixture.ts";

describe("summarizePlants", () => {
  it("opens 1-1 with the level, the sun, its one packet and the one row that takes plants", () => {
    const text = summarizePlants(fixture("1-1-start"));
    expect(text).toContain("Level 1-1 (day). Game time 0.0 s. Waves: 0 of 4 sent (0% through the level).");
    expect(text).toContain("Sun: 150 to spend.");
    expect(text).toContain("- peashooter: 100 sun. Ready.");
    expect(text).toMatch(/^row 2 {2}\. \. \. \. \. \. \. \. \.$/m);
    for (const row of [0, 1, 3, 4]) expect(text).toMatch(new RegExp(`^row ${row} {2}x x x x x x x x x$`, "m"));
    expect(text).toContain("Zombies: none in sight.");
  });

  it("draws plants on the map, and a zombie still walking in under the + column", () => {
    const text = summarizePlants(fixture("1-1-zombie"));
    expect(text).toMatch(/^row 2 {2}P P \. \. \. \. \. \. \. Z$/m);
    expect(text).toContain("- row 2: zombie walking in from the right");
    expect(text).toContain("- peashooter: 100 sun. Recharging, 53% done; then needs 100 more sun.");
    expect(text).toContain("Suns waiting to be collected: 1 (25 sun).");
    expect(text).toContain("Lawnmowers left in rows: 2.");
  });

  it("puts each zombie in its row and column, and lists the plants worth knowing about", () => {
    const text = summarizePlants(fixture("1-8-midgame"));
    expect(text).toMatch(/^row 0 {2}S S S M S W S S \. Z$/m);
    expect(text).toMatch(/^row 1 {2}\. \. \. \. \. Z \. \. \.$/m);
    expect(text).toContain("- row 1: zombie at column 5");
    expect(text).toContain("- row 0: zombie walking in from the right");
    expect(text).toContain("- potato_mine at column 3, row 0: armed");
    expect(text).toContain("Suns waiting to be collected: none.");
    expect(text).toContain("S sunflower, W wall_nut, M potato_mine, . empty, Z zombie, a Z in the + column is still walking in");
  });

  it("says why each packet can't be used yet", () => {
    const text = summarizePlants(fixture("1-8-midgame"));
    expect(text).toContain("- peashooter: 100 sun. Needs 75 more sun.");
    expect(text).toContain("- sunflower: 50 sun. Recharging, 13% done; then needs 25 more sun.");
    expect(text).toContain("- potato_mine: 25 sun. Recharging, 99% done.");
  });

  it("says when a level has no shovel, but only to a player that can dig", () => {
    const noShovel = "This level has no shovel, so nothing can be dug up.";
    expect(summarizePlants(fixture("1-1-start"), { shovel: true })).toContain(noShovel);
    expect(summarizePlants(fixture("1-1-start"))).not.toContain("shovel");
    expect(summarizePlants(fixture("1-8-start"), { shovel: true })).not.toContain("shovel");
  });

  it("leads with the result once the level is won", () => {
    expect(summarizePlants(fixture("1-1-won")).split("\n")[0]).toBe("You won level 1-1!");
  });

  it("says when there's no lawn to show", () => {
    expect(summarizePlants(fixture("award-screen"))).toBe("Level won! The game is showing the award screen.");
  });

  it("says when the level is still waiting for its seed packets to be chosen", () => {
    const waiting = "The level hasn't started yet: it's waiting for its seed packets to be chosen.";
    expect(summarizePlants(fixture("1-9-versus-chooser")).split("\n")[0]).toBe(waiting);
    expect(summarizePlants(fixture("1-9-versus-chooser-unpicked")).split("\n")[0]).toBe(waiting);
    expect(summarizePlants(fixture("1-9-versus-plants-start"))).not.toContain(waiting);
  });

  it("calls nothing missing at the seed chooser that the game only sets out once play begins (D63)", () => {
    // At the chooser the game hasn't filled the bank, put out the mowers or shown the shovel yet.
    const atChooser = summarizePlants(fixture("1-9-versus-chooser-picked"), { shovel: true });
    expect(atChooser).not.toContain("Seed packets:");
    expect(atChooser).not.toContain("shovel");
    expect(atChooser).not.toContain("Lawnmowers");
    // Once play begins, the same level has all three.
    const inPlay = summarizePlants(fixture("1-9-versus-plants-start"), { shovel: true });
    expect(inPlay).toContain("\nSeed packets:\n- peashooter: 100 sun.");
    expect(inPlay).not.toContain("shovel");
    expect(inPlay).toContain("Lawnmowers left in rows: 0, 1, 2, 3, 4.");
  });

  it("names the plants' pick while the level waits at its seed chooser for every player to be ready (D63)", () => {
    expect(summarizePlants(fixture("1-9-versus-chooser-picked")).split("\n")[0]).toBe(
      "The level hasn't started yet: your seed packets are picked (peashooter, sunflower, cherry_bomb, wall_nut, potato_mine, snow_pea), and it starts once every player is ready.",
    );
  });

  it("in a versus level, shows the zombie side's points under the sun; in a normal level, no zombie side", () => {
    expect(summarizePlants(fixture("1-9-versus-plants-start"))).toContain(
      "Sun: 50 to spend.\nThe zombie side has no points yet: the first wave pays it when it arrives.\n",
    );
    expect(summarizePlants(fixture("1-9-versus-plants"))).toContain("Sun: 25 to spend.\nThe zombie side has 1 point left to spend on wave 1.\n");
    expect(summarizePlants(fixture("1-8-midgame"))).not.toContain("zombie side");
  });

  it("says the zombie side has spent a wave's points, not that it has none (D64)", () => {
    const state = fixture("1-9-versus-plants");
    const spent: GameState = { ...state, versus: { ...state.versus!, points: 0 } };
    expect(summarizePlants(spent)).toContain("\nThe zombie side has spent all of wave 1's points.\n");
    expect(summarizePlants(spent)).not.toContain("0 points");
  });
});
