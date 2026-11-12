// Turns the game state into the short text the plants' side reads: a map of the lawn, then the details
// as lists. It only ever gets the plants' view, so nothing hidden from a player can reach Claude.
import { lawnLines, levelLines, packetLine, plantSymbols, words, zombieLine } from "../board-text.ts";
import type { BoardState, GameState } from "../game-client.ts";

type Plant = BoardState["plants"][number];

const list = (items: (string | number)[]) => items.join(", ");

function plantNote(plant: Plant): string | undefined {
  const notes: string[] = [];
  if (plant.damage && plant.damage !== "none") notes.push(words(plant.damage));
  if (plant.state) notes.push(plant.state);
  if (plant.asleep) notes.push("asleep");
  return notes.length > 0 ? `- ${plant.type} at column ${plant.col}, row ${plant.row}: ${notes.join(", ")}` : undefined;
}

// In a versus level a player sends the zombies, paid by each wave, and its points are no secret (D64). Spent
// points read as spent: "0 points left" once made a player wonder how a zombie could be on the lawn.
function zombieSideLine(versus: NonNullable<GameState["versus"]>): string {
  if (versus.wave === 0) return "The zombie side has no points yet: the first wave pays it when it arrives.";
  if (versus.points === 0) return `The zombie side has spent all of wave ${versus.wave}'s points.`;
  return `The zombie side has ${versus.points} point${versus.points === 1 ? "" : "s"} left to spend on wave ${versus.wave}.`;
}

// At the seed chooser: what the level waits for. With a ready check, the plants' pick stays in its bank
// until every player is ready (D63).
function chooserLine(chooser: GameState["seedChooser"]): string {
  if (chooser && chooser.slots > 0 && chooser.picked.length === chooser.slots) {
    return `The level hasn't started yet: your seed packets are picked (${list(chooser.picked)}), and it starts once every player is ready.`;
  }
  return "The level hasn't started yet: it's waiting for its seed packets to be chosen.";
}

export interface SummaryOptions {
  shovel?: boolean; // the player can dig plants up, so say when the level has no shovel
}

export function summarizePlants(state: GameState, options: SummaryOptions = {}): string {
  const board = state.board;
  if (!board) {
    if (state.scene === "award") return "Level won! The game is showing the award screen.";
    return "No level is being played right now.";
  }

  // Until play begins, the game hasn't set everything out: a seed chooser fills the seed bank as it closes, the
  // lawnmowers come after it (CutScene::PlaceLawnItems) and the shovel as play starts (CutScene::ShowShovel).
  // So at the intro, the summary names what's there and calls nothing missing.
  const intro = state.scene === "level_intro";
  const lines: string[] = [];
  if (board.result === "won") lines.push(`You won level ${board.levelName}!`);
  if (board.result === "lost") lines.push(`The zombies got into your house. Level ${board.levelName} is lost.`);
  if (intro) lines.push(chooserLine(state.seedChooser));
  lines.push(...levelLines(state, board));
  const flying = board.sunSpendable - board.sun;
  lines.push(`Sun: ${board.sunSpendable} to spend${flying > 0 ? ` (${flying} of it still flying to the counter)` : ""}.`);
  if (state.versus) lines.push(zombieSideLine(state.versus));

  if (!intro || board.seedPackets.length > 0) {
    lines.push("", "Seed packets:", ...board.seedPackets.map((packet) => packetLine(packet, board.sunSpendable)));
  }
  if (options.shovel && !board.shovel && !intro) lines.push("This level has no shovel, so nothing can be dug up.");

  const lastRow = board.lawn.rows.length - 1;
  lines.push(
    "",
    `Lawn: columns 0-8 run from your house (left) to where zombies come in (right); rows 0-${lastRow} run top to bottom.`,
    ...lawnLines(board, plantSymbols(board)),
  );

  const zombies = [...board.zombies].sort((a, b) => a.row - b.row || a.x - b.x);
  lines.push("", zombies.length > 0 ? "Zombies:" : "Zombies: none in sight.", ...zombies.map((zombie) => zombieLine(zombie, board, "plants")));

  const notes = board.plants.map(plantNote).filter((note) => note !== undefined);
  if (notes.length > 0) lines.push("Plants to note:", ...notes);

  const suns = board.suns.filter((sun) => !sun.beingCollected);
  const sunValue = suns.reduce((total, sun) => total + sun.value, 0);
  lines.push(suns.length > 0 ? `Suns waiting to be collected: ${suns.length} (${sunValue} sun).` : "Suns waiting to be collected: none.");

  const mowerRows = board.mowers.filter((mower) => mower.state === "ready" || mower.state === "rolling_in").map((mower) => mower.row);
  if (mowerRows.length > 0) lines.push(`Lawnmowers left in rows: ${list(mowerRows)}.`);
  else if (!intro) lines.push("Lawnmowers left: none.");
  for (const mower of board.mowers.filter((m) => m.state === "triggered")) lines.push(`A lawnmower is clearing row ${mower.row}.`);

  return lines.join("\n");
}
