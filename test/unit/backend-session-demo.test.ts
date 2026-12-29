import { describe, expect, it } from "vitest";
import type { ServerMessage } from "../../src/shared/protocol/messages";

import {
  DemoSessionService,
  localizeAssetUrls,
  type DemoSessionOptions,
  type SessionCatalog,
} from "../../src/domain/backend";
import { wavFromSamples } from "../../src/domain/backend/ir";
import { namBytes, plainNamBytes, sessionCatalog } from "./fixtures/sessionCatalog";

function session(options: DemoSessionOptions = {}): DemoSessionService {
  return new DemoSessionService(sessionCatalog(), options);
}

function types(messages: ServerMessage[] | Promise<ServerMessage[]>): Promise<string[]> {
  return Promise.resolve(messages).then((list) => list.map((message) => message.type));
}

function noticeText(messages: ServerMessage[]): string {
  const first = messages[0];
  expect(first?.type).toBe("notice");
  return first?.type === "notice" ? first.text : "";
}

function dataOf(message: ServerMessage | undefined): Record<string, unknown> {
  return (message as unknown as { data: Record<string, unknown> }).data;
}

describe("DemoSessionService boot and state", () => {
  it("builds the fake preset and the boot message sequence from the catalog", async () => {
    const demo = session();
    expect(demo.state.preset.name).toBe("US Deluxe - Offline Demo");
    expect(demo.state.selected).toEqual({ dsp: 0, id: "block0" });
    expect(demo.state.blocks.filter((block) => block.id.startsWith("block")).map((block) => block.model)).toEqual([
      "HD2_AmpUSDeluxeVib",
      "HD2_Cab1x12USDeluxe",
      "HD2_DelaySimpleDelay",
      "HD2_ReverbPlate",
    ]);
    const boot = await demo.bootMessages();
    expect(boot.map((message) => message.type)).toEqual([
      "catalog",
      "dspCosts",
      "state",
      "dsp",
      "look",
      "library",
      "options",
      "shown",
    ]);
    const state = boot.find((message) => message.type === "state") as unknown as {
      state: { captures: unknown[]; irs: unknown[] };
    };
    expect(state.state.captures).toHaveLength(3);
    expect(state.state.irs).toHaveLength(2);
    const library = boot.find((message) => message.type === "library") as unknown as {
      library: { rows: unknown[] };
    };
    expect(library.library.rows).toHaveLength(3);
    const look = boot.find((message) => message.type === "look") as unknown as {
      look: { categories: unknown[] };
    };
    expect(look.look.categories.length).toBeGreaterThan(0);
    const options = boot.find((message) => message.type === "options") as unknown as {
      options: { layout: string };
    };
    expect(options.options.layout).toBe("workbench");
    expect(demo.dspState()).toEqual([
      { used: 43.5, budget: 75, level: "" },
      { used: 0, budget: 75, level: "" },
    ]);
  });

  it("serves the Focus navigation messages and refuses unknown menu entries", async () => {
    const demo = session();
    expect(await demo.handle({ name: "menu", value: "focus" })).toEqual([{ type: "demoNavigate", href: "/focus" }]);
    expect(await demo.handle({ name: "exit" })).toEqual([{ type: "demoNavigate", href: "/" }]);
    expect(noticeText((await demo.handle({ name: "menu", value: "classic" })) as ServerMessage[])).toBe(
      "This action is not available in the offline demo.",
    );
  });

  it("selects every chain block by answering with state, and refuses an unknown one", async () => {
    const demo = session();
    for (const block of demo.state.blocks.filter((item) => item.id.startsWith("block"))) {
      expect(await types(demo.handle({ name: "select", value: { dsp: block.dsp, id: block.id } }))).toEqual([
        "state",
        "dsp",
      ]);
      expect(demo.state.selected).toEqual({ dsp: block.dsp, id: block.id });
    }
    expect(
      noticeText((await demo.handle({ name: "select", value: { dsp: 0, id: "block99" } })) as ServerMessage[]),
    ).toBe("The block is not in the demo preset.");
  });

  it("withholds all Levels actions in the offline demo with a Floor explanation", async () => {
    const demo = session();
    for (const doing of ["levelScan", "levelApply", "levelUndo", "levelGuitar", "levelGuitarRemove", "levelCancel"]) {
      const messages = (await demo.handle({ name: "levels", value: { do: doing } })) as ServerMessage[];
      expect(noticeText(messages)).toBe("Levels needs a connected Floor. The offline demo has no audio or Floor.");
    }
  });

  it("does not expose A/B Hear in the offline demo", async () => {
    const demo = session();
    for (const doing of ["listen", "listenStop"]) {
      const messages = (await demo.handle({
        name: "levels",
        value: { do: doing, arg: "cap1", key: "pedal" },
      })) as ServerMessage[];
      expect(noticeText(messages)).toContain("Hear needs a live Floor session");
    }
    const status = await demo.handle({ name: "levels", value: { do: "open", page: "library" } });
    const opened = status.find((message) => message.type === "session" && message.kind === "status");
    const data = dataOf(opened);
    expect(data["can_train"]).toBe(false);
    expect(data["can_optimize"]).toBe(false);
    expect(data).not.toHaveProperty("listen_source");
  });
});

describe("DemoSessionService in-memory editing", () => {
  it("edits models and parameters in memory while refusing Floor writes", async () => {
    const demo = session();
    const result = await demo.handle({
      name: "model",
      value: { dsp: 0, id: "block0", symbol: "HD2_AmpPlacaterClean" },
    });
    expect((await types(result))[0]).toBe("state");
    expect(demo.state.blocks[1]?.model).toBe("HD2_AmpPlacaterClean");
    expect(
      await types(demo.handle({ name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 7.0 } })),
    ).toEqual(["state", "dsp"]);
    const before = demo.state.values.Drive;
    expect(await types(demo.handle({ name: "floor", value: { do: "refresh" } }))).toEqual(["floor"]);
    for (const request of [
      { name: "save" },
      { name: "floor", value: { do: "send" } },
      { name: "tray", value: { do: "save" } },
    ]) {
      expect((await types(demo.handle(request)))[0]).toBe("notice");
      expect(demo.state.values.Drive).toBe(before);
    }
  });

  it("simulates bypass, assignments, gesture history, snapshots, tempo and split types", async () => {
    const demo = session();
    await demo.handle({ name: "assign", value: { dsp: 0, id: "block0", field: "controller", key: "Drive", value: 1 } });
    expect(demo.state.assign?.controls.Drive?.controller).toBe(1);
    await demo.handle({ name: "undo" });
    expect(demo.state.assign?.controls.Drive?.controller).toBe(19);
    await demo.handle({ name: "redo" });
    expect(demo.state.assign?.controls.Drive?.controller).toBe(1);

    await demo.handle({ name: "set", value: { dsp: 0, id: "block0", key: "@enabled", value: false, phase: "single" } });
    expect(demo.state.blocks[1]?.enabled).toBe(false);
    await demo.handle({ name: "undo" });
    expect(demo.state.blocks[1]?.enabled).toBe(true);
    await demo.handle({ name: "redo" });
    expect(demo.state.blocks[1]?.enabled).toBe(false);

    const start = demo.state.values.Drive;
    for (const [phase, value] of [
      ["begin", 2.0],
      ["move", 4.0],
      ["move", 6.0],
      ["end", 8.0],
    ] as const) {
      await demo.handle({ name: "set", value: { dsp: 0, id: "block0", key: "Drive", value, phase } });
    }
    await demo.handle({ name: "undo" });
    expect(demo.state.values.Drive).toBe(start);

    const before = demo.state.values.Drive;
    await demo.handle({ name: "snapshot", value: 1 });
    expect(demo.state.values.Drive).not.toBe(before);
    await demo.handle({ name: "snapValue", value: { dsp: 0, id: "block0", snapshot: 1, key: "Drive", value: 9.0 } });
    expect(demo.state.values.Drive).toBe(9.0);

    await demo.handle({ name: "tempo", value: 128.0 });
    expect(demo.state.tempo).toBe(128);
    expect(noticeText((await demo.handle({ name: "tempo", value: 500 })) as ServerMessage[])).toContain("20 and 300");
    expect(demo.state.tempo).toBe(128);

    demo.state.topology = ["SABJ", "A"];
    demo.state.blocks.push(
      { dsp: 0, id: "split", model: "HD2_AppDSPFlowSplitY", position: 2, path: 0, enabled: true },
      { dsp: 0, id: "join", model: "HD2_AppDSPFlowJoin", position: 6, path: 0, enabled: true },
    );
    expect(
      (await types(demo.handle({ name: "splitType", value: { dsp: 0, symbol: "HD2_AppDSPFlowSplitAB" } })))[0],
    ).toBe("state");
    expect(demo.state.blocks.find((block) => block.id === "split")?.model).toBe("HD2_AppDSPFlowSplitAB");
  });

  it("adds, moves and removes chain blocks", async () => {
    const demo = session();
    expect(
      (
        await types(demo.handle({ name: "add", value: { dsp: 1, lane: 0, place: 0, symbol: "HD2_DelaySimpleDelay" } }))
      )[0],
    ).toBe("state");
    const added = demo.state.blocks.find((block) => block.dsp === 1 && block.id.startsWith("block"));
    expect(added?.model).toBe("HD2_DelaySimpleDelay");
    await demo.handle({ name: "move", value: { dsp: 1, id: added?.id, lane: 0, place: 1 } });
    expect(demo.state.blocks.find((block) => block.dsp === 1 && block.id === added?.id)?.position).toBe(1);
    await demo.handle({ name: "remove", value: { dsp: 1, id: added?.id } });
    expect(demo.state.blocks.some((block) => block.dsp === 1 && block.id.startsWith("block"))).toBe(false);
  });

  it("edits the demo assignment fields and rejects malformed values", async () => {
    const demo = session();
    await demo.handle({ name: "assign", value: { dsp: 0, id: "block0", field: "fsIndex", key: "", value: 3 } });
    expect(demo.state.assign?.footswitch.index).toBe(3);
    await demo.handle({ name: "assign", value: { dsp: 0, id: "block0", field: "fsLabel", key: "", value: "Drive" } });
    expect(demo.state.assign?.footswitch.label).toBe("Drive");
    expect(
      noticeText(
        (await demo.handle({
          name: "assign",
          value: { dsp: 0, id: "block0", field: "fsIndex", key: "", value: 13 },
        })) as ServerMessage[],
      ),
    ).toContain("between 1 and 12");
    expect(
      noticeText(
        (await demo.handle({
          name: "assign",
          value: { dsp: 0, id: "block0", field: "fsLabel", key: "", value: "é" },
        })) as ServerMessage[],
      ),
    ).toContain("ASCII");
    expect(
      noticeText(
        (await demo.handle({
          name: "assign",
          value: { dsp: 0, id: "block0", field: "min", key: "Drive", value: 2 },
        })) as ServerMessage[],
      ),
    ).toContain("Invalid control value");
  });
});

describe("DemoSessionService side views and library", () => {
  it("works with in-memory captures, IRs, library edits and looks", async () => {
    const demo = session();
    expect((await demo.handle({ name: "capture", value: { dsp: 0, id: "block0", slot: 2 } }))[0]?.type).toBe("state");
    expect(demo.state.blocks[1]?.model).toBe("HD2_AmpNAMLite");
    expect(demo.state.blocks[1]?.slot).toBe(2);
    expect(
      (
        await demo.handle({
          name: "add",
          value: { dsp: 1, lane: 0, place: 0, symbol: "HD2_ImpulseResponse1024", slot: 10 },
        })
      )[0]?.type,
    ).toBe("state");
    const irBlock = demo.state.blocks.find((block) => block.dsp === 1 && block.id.startsWith("block"));
    expect((await demo.handle({ name: "ir", value: { dsp: 1, id: irBlock?.id, slot: 11 } }))[0]?.type).toBe("state");

    const identity = Object.keys(demo.libraryEntries)[0] ?? "";
    expect((await demo.handle({ name: "library", value: { do: "gear", id: identity, value: "cab" } }))[0]?.type).toBe(
      "library",
    );
    expect(demo.libraryEntries[identity]?.gear).toBe("cab");
    const before = demo.state.captures.length;
    expect((await demo.handle({ name: "levels", value: { do: "use", arg: identity } }))[0]?.type).toBe("state");
    expect(demo.state.captures.length).toBeGreaterThanOrEqual(before);
    expect(
      (await demo.handle({ name: "look", value: { scope: "default", category: "default", scene: "studio" } }))[0]?.type,
    ).toBe("look");
    const status = await demo.handle({ name: "levels", value: { do: "open", page: "library" } });
    expect(status[0]?.type).toBe("session");
    expect(dataOf(status[0])?.text).toContain("Demo session");
    const imported = await demo.importNamData(plainNamBytes(), "Temporary capture.nam");
    expect(imported[0]?.type).toBe("library");
    expect(demo.libraryView().rows.some((row) => row.name === "Temporary capture")).toBe(true);
  });

  it("lands dropped IR and capture files in the next demo slots", async () => {
    const demo = session();
    const wav = wavFromSamples([0.1, 0.1, 0.1]);
    const messages = demo.importIrData(wav, "Custom IR.wav");
    expect(messages.some((message) => message.type === "notice")).toBe(true);
    expect(demo.state.irs.at(-1)).toEqual({ slot: 4, name: "Custom IR" });
    expect(noticeText(demo.importIrData(wav, "Custom IR.wav"))).toContain("already");
    const added = await demo.importCaptureData(plainNamBytes(), "Dropped capture.nam");
    expect(added.some((message) => message.type === "state")).toBe(true);
    const entry = Object.values(demo.libraryEntries).find((item) => item.name === "Dropped capture");
    const slots = entry?.["irSlots"];
    const slot = Array.isArray(slots) ? slots[0] : undefined;
    expect(slot).toBe(5);
    expect(demo.state.captures.some((row) => row.slot === slot && row.name === "Dropped capture")).toBe(true);
    expect(demo.importIrData(new TextEncoder().encode("not a wav"), "Broken.wav")[0]?.type).toBe("notice");
  });

  it("clears slots, mirrors pictures, and refuses used slots", async () => {
    const demo = session();
    const cleared = await demo.handle({ name: "clear", value: { slots: [3] } });
    expect((await types(cleared))[0]).toBe("state");
    expect(demo.state.captures.every((row) => row.slot !== 3)).toBe(true);
    expect(Object.values(demo.libraryEntries).every((entry) => !(entry.irSlots as number[]).includes(3))).toBe(true);
    await demo.handle({ name: "capture", value: { dsp: 0, id: "block0", slot: 2 } });
    expect(noticeText((await demo.handle({ name: "clear", value: { slots: [2] } })) as ServerMessage[])).toContain(
      "still uses this slot",
    );
    const identity = Object.keys(demo.libraryEntries)[0] ?? "";
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    const encoded = Buffer.from(png).toString("base64");
    expect((await demo.handle({ name: "library", value: { do: "icon", id: identity, value: "" } }))[0]?.type).toBe(
      "library",
    );
    expect(demo.importDemoPicture({ id: identity, data: encoded })[0]?.type).toBe("library");
    expect(Object.keys(demo.demoPictures)).toHaveLength(1);
    expect(demo.importDemoPicture({ id: identity, data: "not png" })[0]?.type).toBe("notice");
  });
});

describe("DemoSessionService injected ports and deferred hardware actions", () => {
  it("uses an injected NAM converter and reports missing conversion", async () => {
    const plain = session();
    const unavailable = await plain.importNamData(plainNamBytes(), "A.nam");
    expect(unavailable[0]?.type).toBe("library");
    expect(noticeText(unavailable.slice(1) as ServerMessage[])).toContain("nam2ir.py is missing");

    let converted = false;
    const withConverter = session({
      namConverter: {
        available: () => true,
        convert: (_data, name) => {
          converted = name === "A.nam";
          return wavFromSamples([0.1]);
        },
      },
    });
    const success = await withConverter.importNamData(plainNamBytes(), "A.nam");
    expect(converted).toBe(true);
    const identity = Object.keys(withConverter.namBytes).find((key) => key.endsWith(".wav"));
    expect(identity).toBeDefined();
    expect(noticeText(success.slice(1) as ServerMessage[])).toContain("A2 Lite conversion");

    const failing = session({
      namConverter: {
        available: () => true,
        convert: () => {
          throw new Error("no 3-channel WaveNet model");
        },
      },
    });
    const refused = await failing.importNamData(plainNamBytes(), "B.nam");
    expect(noticeText(refused.slice(1) as ServerMessage[])).toContain("3-channel WaveNet");
  });

  it("drives TONE3000, Floor refresh and native containers through typed ports", async () => {
    const tone = session({
      tone: {
        choose: () => [{ type: "tone", tone: { chosen: true } }],
        cancel: () => [{ type: "tone", tone: { cancelled: true } }],
        status: { ready: true },
      },
    });
    expect((await tone.handle({ name: "tone", value: { do: "choose" } }))[0]?.type).toBe("tone");
    expect((await tone.handle({ name: "tone", value: { do: "cancel" } }))[0]?.type).toBe("tone");
    expect((await tone.handle({ name: "tone" }))[0]?.type).toBe("tone");

    const bare = session();
    expect(noticeText((await bare.handle({ name: "tone", value: { do: "choose" } })) as ServerMessage[])).toContain(
      "TONE3000",
    );
    expect((await bare.handle({ name: "floor", value: { do: "refresh" } }))[0]?.type).toBe("floor");

    let written: unknown;
    const native = session({
      nativeContainer: {
        read: (_data, filename) => ({
          payload: { presets: [{ meta: { name: "Old" } }] },
          wrapper: { schema: "L6Preset" },
          name: filename === "plain.hlx" ? "Demo Preset" : "",
        }),
        write: (payload, _wrapper, suffix) => {
          written = { payload, suffix };
          return new TextEncoder().encode('{"ok":true}');
        },
      },
    });
    const imported = await native.importNativeData(new TextEncoder().encode("x"), "plain.hlx");
    expect(imported[0]?.type).toBe("state");
    expect(native.state.preset.name).toBe("Demo Preset");
    expect(native.state.presets[0]).toBe("Demo Preset");
    const exported = await native.exportNativeData(".hls");
    expect(exported?.[0]).toBe("Demo Preset.hls");
    expect(exported?.[1]).toEqual(new TextEncoder().encode('{"ok":true}'));
    const payload = (written as { payload: { presets: { meta: { name: string } }[] } }).payload;
    expect(payload.presets[0]?.meta.name).toBe("Demo Preset");
    expect(typeof (await bare.importNativeData(new Uint8Array(), "plain.hls"))[0]).toBe("object");
  });

  it("rewrites only the local Focus asset hosts", () => {
    expect(
      localizeAssetUrls({ picture: "https://models.focus.example/amp.png", other: "https://example.com/x.png" }),
    ).toEqual({ picture: "/assets/models/amp.png", other: "https://example.com/x.png" });
    expect(localizeAssetUrls(["https://app.focus.example/focus_view.html"])).toEqual(["/assets/app/focus_view.html"]);
  });
});
