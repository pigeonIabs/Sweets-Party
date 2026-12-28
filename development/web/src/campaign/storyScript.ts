import type { GameSfxCue } from "../components/GameSfx";

// A shot can span several lines. A wordless beat has an accessible
// description instead of a speaker, and can be paused or revisited too.
type Cue = [at: number, sound: GameSfxCue, pitch?: number, volume?: number];
type Beat = {
  shot: string;
  seconds: number;
  still: number;
  mark?: string;
  sounds?: Cue[];
} & (
  | { speaker: string; line: string; visual?: string; description?: never }
  | { description: string; speaker?: never; line?: never; visual?: never }
);

function sequence<const T extends string>(beats: (Beat & { shot: T })[]) {
  let offset = 0;
  return beats.map((beat, i) => {
    if (beat.shot !== beats[i - 1]?.shot) offset = 0;
    const timed = { ...beat, offset, sounds: beat.sounds ?? [] };
    offset += beat.seconds;
    return timed;
  });
}

// Screen action and its corresponding sound must land on the same frame.
export const scatter = { launch: 0, impact: .28, gone: .34, settle: .46, crawl: .51 };
export const strike = { start: 1.24, hit: 1.44 };
export const fracture = { break: .24, king: 1.02, knight: 1.19 };

const grove = sequence([
  { shot: "seize", speaker: "Narrator", line: "After Kirby beat him, Magolor wanted nothing to do with the Master Crown.",
    visual: "The Master Crown explodes apart. Two pieces fly off. The green jewel hits the floor beside Magolor, and he crawls away.",
    seconds: 5.54, still: .135, sounds: [[scatter.launch, "story-snap", .86, .82], [scatter.launch, "crown-wind", 1.17, .55],
      [scatter.impact, "story-clasp", .79, .37], [scatter.settle, "story-clasp", 1.12, .14],
      [.93, "story-grab", .83, .12], [2.46, "story-grab", .65, .09],
      [3.98, "story-grab", 1.04, .13], [4.96, "story-grab", .75, .22]] },
  { shot: "seize", speaker: "Narrator", mark: "pursuit", line: "But the Master Crown wouldn’t die that easily.",
    visual: "Golden tendrils grow from the jeweled fragment, seize Magolor by the head and fasten the fragment to his hood.",
    seconds: 4.16, still: 2.69, sounds: [[.06, "void-twist", .77, .39], [1.38, "void-vortex", .81, .35], [2.29, "story-grab", .85, .75], [3.59, "story-clasp", .79, .5], [3.59, "void-strike", .72, .4]] },
  { shot: "seize", mark: "roar", description: "Magolor transforms and roars.",
    seconds: 2.08, still: .74, sounds: [[.02, "void-unfold", .9, .22], [.29, "story-roar", 1, .97]] },
  { shot: "landing", speaker: "Narrator", line: "Unless each piece is destroyed, it won’t die.",
    visual: "A shard slams into Whispy’s trunk and lodges in the bark.",
    seconds: 3.85, still: 1.72, sounds: [[.04, "crown-wind", .98, .24], [strike.start-.11, "crown-blade", 1.2, .5],
      [strike.hit, "void-strike", .79, .63], [strike.hit, "story-wood", .89, .84], [2.85, "void-twist", .87, .22]] },
  { shot: "landing", mark: "roots", description: "Whispy’s eyes narrow. Roots burst out of the ground.",
    seconds: 1.95, still: 1.56, sounds: [[.14, "story-wood", .72, .65], [.48, "void-vortex", .78, .19]] },
]);

const groveClear = sequence([
  { shot: "free", description: "The shard breaks. Whispy’s roots uncurl.",
    seconds: 3.16, still: 2.25, sounds: [[.24, "void-counter", .81, .38], [1.48, "void-break", 1.14, .38]] },
  { shot: "apple", description: "Whispy lowers an apple to Kirby.",
    seconds: 2.3, still: 1.92, sounds: [[.21, "crown-wind", 1.06, .2], [1.23, "map-land", .88, .35]] },
]);

const summit = sequence([
  { shot: "report", speaker: "Escargoon", line: "Sire! Sire!",
    seconds: 1.89, still: 1.42 },
  { shot: "audience", speaker: "Escargoon", line: "I found this shiny piece of gold outside on my walk.",
    seconds: 4.38, still: 3.28, sounds: [[1.77, "void-counter", 1.28, .21]] },
  { shot: "audience", speaker: "Escargoon", mark: "show", line: "I figured you’d be interested.",
    seconds: 2.45, still: 1.63 },
  { shot: "audience", speaker: "King Dedede", mark: "inspect", line: "What is that?",
    seconds: 1.91, still: 1.1 },
  { shot: "audience", speaker: "Escargoon", mark: "guess", line: "I think it’s part of a crown or something.",
    seconds: 3.58, still: 1.65 },
  { shot: "audience", speaker: "King Dedede", mark: "claim", line: "Well, then it must be mine! Give it here!",
    seconds: 3.87, still: 3.14, sounds: [[2.77, "map-land", .84, .31], [2.89, "story-clasp", .98, .29]] },
  { shot: "warning", speaker: "Meta Knight", line: "No! Sire, that’s a piece of the Master Crown!",
    seconds: 3.61, still: 1.77, sounds: [[.04, "crown-wind", 1.17, .43], [.68, "map-land", 1.06, .29]] },
  { shot: "warning", speaker: "Meta Knight", mark: "reach", line: "It must be destroyed! Give it to me!",
    seconds: 3.26, still: 2.82, sounds: [[2.51, "story-clasp", .94, .34]] },
  { shot: "warning", speaker: "King Dedede", mark: "refuse", line: "What? No way, bozo!",
    seconds: 2.13, still: 1.46 },
  { shot: "tug", description: "Dedede and Meta Knight pull the piece of gold back and forth.",
    seconds: 2.53, still: 1.45, sounds: [[.24, "crown-wind", 1.22, .28], [.9, "crown-wind", .89, .27], [1.59, "story-grab", .71, .42], [2.02, "void-vortex", .78, .30]] },
  { shot: "split", description: "The piece snaps in two. Dedede and Meta Knight fall backwards.",
    seconds: 1.58, still: .62, sounds: [[fracture.break, "story-snap", .96, .89], [fracture.break, "void-break", .93, .24],
      [fracture.king, "story-clasp", .74, .64], [fracture.knight, "story-clasp", 1.2, .59]] },
  { shot: "split", mark: "bound", description: "One half clamps onto Dedede’s hat and the other onto Meta Knight’s mask.",
    seconds: 1.29, still: .7 },
]);

const summitClear = sequence([
  { shot: "free", description: "Both halves of the shard lift free and crumble.",
    seconds: 3.13, still: 2.24, sounds: [[.24, "void-counter", .81, .38], [1.48, "void-break", 1.14, .39]] },
  { shot: "stairs", description: "Meta Knight takes flight. Dedede and Escargoon watch him go.",
    seconds: 1.91, still: 1.2, sounds: [[.18, "crown-wind", .89, .34]] },
]);

export const voidCall = "Kirby, I can’t get this shard off.";

const epilogue = sequence([
  { shot: "unravel", description: "The last fragment of the Crown shatters above Magolor.",
    seconds: 3.38, still: 2.72, sounds: [[.42, "void-break", .83, .39]] },
  { shot: "home", description: "Back in the grove, Magolor feels the top of his hood. The Crown is gone.",
    seconds: 2.94, still: 2.05, sounds: [[.42, "crown-wind", .94, .27]] },
  { shot: "home", mark: "offer", description: "Whispy lowers an apple into Magolor’s hands.",
    seconds: 3.19, still: 2.21, sounds: [[.35, "crown-wind", .85, .21], [1.48, "map-land", .94, .23]] },
]);

export const scenes = { grove, groveClear, summit, summitClear, epilogue };
export type Shot = (typeof scenes)[keyof typeof scenes][number]["shot"];

function at(beats: (Beat & { offset: number })[], mark: string) {
  return beats.find(beat => beat.mark === mark)!.offset;
}

export const action = {
  pursuit: at(grove, "pursuit"), roar: at(grove, "roar"), roots: at(grove, "roots"),
  show: at(summit, "show"), inspect: at(summit, "inspect"), guess: at(summit, "guess"),
  claim: at(summit, "claim"), reach: at(summit, "reach"), refuse: at(summit, "refuse"),
  offer: at(epilogue, "offer"),
};
