// The zombie side's MCP tools, called through a real MCP client and server. The game is the stand-in
// the plants' tool tests use too, replaying the zombie seat's real views and the game's own replies to
// sendZombie. The end-to-end tests check the same tools against the real game.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import type { Game } from "../../src/game-client.ts";
import { Lobby, NOT_READY } from "../../src/mcp/shared.ts";
import { registerZombieTools } from "../../src/zombies/tools.ts";
import { fixture, fixtureAt, reply } from "../fixtures/fixture.ts";
import { StandInGame } from "../stand-in-game.ts";

// With a lobby, as in a match with a player on each side, the zombies get ready too (D62).
async function connect(game: Game, speed = 1, lobby?: Lobby): Promise<Client> {
  const server = new McpServer({ name: "pvz", version: "test" });
  registerZombieTools(server, [...(lobby ? (["ready"] as const) : []), "get_state", "send_zombie", "wait"], { game, clock: "realtime", speed, lobby });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "test" });
  await client.connect(clientSide);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  return { text: content[0]?.text ?? "", isError: result.isError === true };
}

// A refused send: its reason, then the first line of the game, which it shows as every reply does.
function refusal({ text, isError }: { text: string; isError: boolean }) {
  const [why, game] = text.split("\n\n");
  return { isError, why, then: game?.split("\n")[0] };
}

describe("zombie tools", () => {
  it("get_state shows the zombie seat's own view, never the plants'", async () => {
    const game = new StandInGame(fixture("1-9-versus-midgame"));
    const { text } = await call(await connect(game), "get_state");
    expect(game.views).toEqual(["zombies"]);
    expect(text).toContain("- row 0: conehead_zombie walking in from the right");
  });

  it("send_zombie sends the zombie named, by the game's name for it, into the row asked for", async () => {
    const game = new StandInGame(fixture("1-9-versus-midgame"));
    const { text, isError } = await call(await connect(game), "send_zombie", { zombie: "Conehead Zombie", row: 2 });
    expect(isError).toBe(false);
    expect(game.actions).toEqual([{ type: "sendZombie", zombie: "conehead_zombie", row: 2 }]);
    expect(game.views.every((view) => view === "zombies")).toBe(true);
    // The recorded reply left 0 points, and the state after says the payday is wave 4.
    expect(text.split("\n")[0]).toBe("Sent a conehead_zombie into row 2. 0 points left for wave 4.");
    expect(text).toContain("Each row's defence:");
  });

  it("send_zombie aims a bungee at the column asked for", async () => {
    const game = new StandInGame(fixture("1-9-versus-midgame"));
    const { text } = await call(await connect(game), "send_zombie", { zombie: "bungee_zombie", row: 1, col: 4 });
    expect(game.actions).toEqual([{ type: "sendZombie", zombie: "bungee_zombie", row: 1, col: 4 }]);
    expect(text.split("\n")[0]).toBe("Sent a bungee_zombie onto column 4, row 1. 0 points left for wave 4.");
  });

  it("send_zombie says when a zombie is held for a huge wave", async () => {
    const game = new StandInGame(fixture("1-9-versus-warning"));
    game.replies.sendZombie = reply("zombie-held");
    const { text } = await call(await connect(game), "send_zombie", { zombie: "conehead_zombie", row: 1 });
    expect(text.split("\n")[0]).toBe("Held a conehead_zombie to go into row 1 when wave 10 arrives with its flag zombie. 7 points left for wave 10.");
  });

  it("send_zombie passes on the game's reason when it refuses, then shows the game", async () => {
    const game = new StandInGame(fixture("1-9-versus-midgame"));
    const then = "Level 1-9 (day). Game time 96.0 s. Waves: 4 of 20 sent (13% through the level).";
    game.replies.sendZombie = reply("zombie-refused");
    expect(refusal(await call(await connect(game), "send_zombie", { zombie: "zombie", row: 1 }))).toEqual({
      isError: true,
      why: "Not sent: zombie costs 1 and there are 0 points left to spend on wave 1.",
      then,
    });
    game.replies.sendZombie = reply("not-versus");
    expect(refusal(await call(await connect(game), "send_zombie", { zombie: "zombie", row: 1 }))).toEqual({
      isError: true,
      why: "Not sent: this level isn't being played in versus.",
      then,
    });
  });

  it("send_zombie sends nothing once the level is over, and says who won", async () => {
    const game = new StandInGame(fixture("1-1-won"));
    expect(await call(await connect(game), "send_zombie", { zombie: "zombie", row: 2 })).toEqual({
      isError: true,
      text: "The plants held out and won level 1-1. The level is over, so you can stop playing.",
    });
    expect(game.actions).toEqual([]);
  });

  it("wait ends early when a wave pays, and says when it's a huge wave", async () => {
    // The payday comes half a second of game time in, long before the 30 s are up.
    const game = new StandInGame(fixture("1-9-versus-midgame"), fixture("1-9-versus-midgame"), fixtureAt("1-9-versus-warning", 9601 + 50));
    const started = Date.now();
    const { text } = await call(await connect(game), "wait", { seconds: 30 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(text.split("\n")[0]).toBe("Wave 10 paid you 7 points. It's a huge wave: zombies you send now are held, and walk on with its flag zombie.");
  });

  it("wait lets its seconds pass at the session's speed when no wave pays", async () => {
    const game = new StandInGame(fixture("1-9-versus-midgame"), fixtureAt("1-9-versus-midgame", 9601 + 200));
    const started = Date.now();
    // 2 s of game time at 40 times normal speed is 50 ms, sooner than the 250 ms it looks for a payday.
    const { text } = await call(await connect(game, 40), "wait", { seconds: 2 });
    const took = Date.now() - started;
    expect(took).toBeGreaterThanOrEqual(45);
    expect(took).toBeLessThan(240);
    expect(text.split("\n")[0]).toBe("2 s passed.");
  });

  it("wait goes by the game's clock: it waits on while game time stands still", async () => {
    // 2 s of game time at 40x takes 50 ms, but game time stood still at the first look and then moved
    // on 1 s at a time, so the wait looks three times after the first.
    const game = new StandInGame(
      fixture("1-9-versus-midgame"),
      fixture("1-9-versus-midgame"),
      fixtureAt("1-9-versus-midgame", 9601 + 100),
      fixtureAt("1-9-versus-midgame", 9601 + 200),
    );
    const { text } = await call(await connect(game, 40), "wait", { seconds: 2 });
    expect(game.views).toHaveLength(4);
    expect(text.split("\n")[0]).toBe("2 s passed.");
    expect(text).toContain("Game time 98.0 s.");
  });

  it("while the plants choose their seed packets, wait ends when play begins, and a send says the level hasn't started", async () => {
    const game = new StandInGame(fixture("1-9-versus-zombies-chooser"), fixture("1-9-versus-zombies-chooser"), fixture("1-9-versus-start"));
    const client = await connect(game);
    const started = Date.now();
    const { text } = await call(client, "wait", { seconds: 30 });
    // Game time stands still at the seed chooser; without the end at play it would stand for 30 s.
    expect(Date.now() - started).toBeLessThan(5000);
    expect(text.split("\n")[0]).toBe("Play has begun: the plants have chosen their seed packets.");
    expect(text).toContain("Your points: none yet. The first wave pays you when it arrives.");

    const early = new StandInGame(fixture("1-9-versus-zombies-chooser"));
    early.replies.sendZombie = reply("send-at-seed-chooser");
    expect(refusal(await call(await connect(early), "send_zombie", { zombie: "zombie", row: 2 }))).toEqual({
      isError: true,
      why: "Not sent: the level hasn't started yet, as the plants are choosing their seed packets.",
      then: "Level 1-9 (day). Game time 0.0 s. Waves: 0 of 20 sent (0% through the level).",
    });
  });

  it("before a match with a player on each side starts, refuses sends and waits until the zombies are ready, while get_state shows the game under why (D62)", async () => {
    const game = new StandInGame(fixture("1-9-versus-zombies-chooser"));
    const client = await connect(game, 1, new Lobby(["plants", "zombies"]));
    expect(await call(client, "send_zombie", { zombie: "zombie", row: 2 })).toEqual({ isError: true, text: NOT_READY });
    expect(await call(client, "wait", { seconds: 30 })).toEqual({ isError: true, text: NOT_READY });
    expect(game.actions).toEqual([]);
    const { text, isError } = await call(client, "get_state");
    expect(isError).toBe(false);
    expect(text.split("\n\n")[0]).toBe(NOT_READY);
    expect(text).toContain("The level hasn't started yet: the plants are choosing their seed packets.");
  });

  it("ready says the zombies are ready, even while the plants choose their seeds, and waits for the match to start", async () => {
    const lobby = new Lobby(["plants", "zombies"]);
    lobby.markReady("plants");
    const game = new StandInGame(fixture("1-9-versus-zombies-chooser"));
    const client = await connect(game, 1, lobby);
    const startOnReady = async () => {
      while (!lobby.isReady("zombies")) await new Promise((resolve) => setTimeout(resolve, 10));
      lobby.start();
    };
    const [{ text, isError }] = await Promise.all([call(client, "ready"), startOnReady()]);
    expect(isError).toBe(false);
    expect(text.split("\n\n")[0]).toBe("Everyone's ready: the match has started.");
    expect(text).toContain("The level hasn't started yet: the plants are choosing their seed packets.");
    game.replies.sendZombie = reply("send-at-seed-chooser");
    expect(refusal(await call(client, "send_zombie", { zombie: "zombie", row: 2 })).why).toBe(
      "Not sent: the level hasn't started yet, as the plants are choosing their seed packets.",
    );
  });

  it("wait ends when the level does, with the result told from the zombies' side", async () => {
    // The level ends a moment in, before any wave pays: the recording's wave is set back to the one the wait began in.
    const midgame = fixture("1-9-versus-midgame");
    const lost = fixtureAt("1-2-versus-lost", 9601 + 50);
    const game = new StandInGame(midgame, { ...lost, versus: { ...lost.versus!, wave: midgame.versus!.wave } });
    expect((await call(await connect(game), "wait", { seconds: 30 })).text).toBe(
      "Your zombies got into the house: you won level 1-2! The level is over, so you can stop playing.",
    );
  });
});
