import masterCrown from "./campaign/art/master-crown.png";
import { marketGrid } from "./game/marketGrid";
import { formatCount } from "./game/formatCount";
import { bossPartyResult, isBossParty } from "./game/bossParty";
import { giftPoints, linksTo, printedPoints, servingPair } from "./game/serving";
import { crownBattle, freed, marketThreat, attackNames, type CrownAttack } from "./game/crown";
import soulPortrait from "./campaign/art/soul-portrait.webp?no-inline";
import { isVoidDuel, voidBattle } from "./game/voidBattle";
import { useBossImpact } from "./campaign/useVoidImpact";
import { BoardDepth } from "./campaign/VoidBoard";
import { SnaredChip, useSnareSlots, type SnareGrip } from "./campaign/GroveSnare";
import { SpellIcon, SpellNotice } from "./campaign/VoidMarks";
import { beamPicks, inBlackHole, pendingThorns, spellHint, spellName, type Spell } from "./game/voidMagic";
import { GoalTracker, StageFinish, StageRewards } from "./campaign/StageGoal";
import { StoryLandscape } from "./campaign/StoryLandscape";
import { CaseButton, Pin, WornPin } from "./campaign/Prizes";
import { Wardrobe, lockHint, useWardrobe } from "./campaign/wardrobe";
import { canWear, finishingMenu, owns, PRIZES, scoringInvitation, wonPrizes, type Souvenir } from "./game/souvenirs";
import { hasReveal, STAGES, stageById, type Stage } from "./game/stages";
import { available, brokenLinks, campaignComplete, editStageClears, nextStage, stageStatus, type StageEdits, type StageStatus } from "./game/campaign";
import type { PinId } from "./game/pins";
import { AwardCollection } from "./components/AwardCollection";
import { CoachMoveCheck } from "./components/CoachMoveCheck";
import { SaveEditor } from "./components/SaveEditor";
import { SweetPrint } from "./components/FriendshipHeart";
import { usePrintedRecipe } from "./components/usePrintedRecipe";
import { SoulMelterExAvatarFlames } from "./components/SoulMelterExAvatarFlames";
import { observeOpponentArc } from "./game/opponentArcSizing";
import { openPlacementTargets } from "./game/placements";
import { explicitGameAction, newerRoom, recipeDisplaySlots, selectedRoomIngredient } from "./game/roomVisuals";
import {
  createContext,
  useContext,
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ImgHTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { GUEST_LIBRARY, HELPERS, INGREDIENTS, PLAYER_ACCENTS, RECIPE_LIBRARY, canonicalHeartColors, isRedRequirement } from "./game/data";
import {
  BOARD_ASSETS,
  DECK_ART,
  characterTokenArt,
  guestArt,
  ingredientArt,
  medalArt,
  playerBoardArtForSeat,
  recipeArt,
  recipeDisplayName,
  scoreMarkerArtForSeat,
  tokenArt,
  type MedalTier,
} from "./game/assets";
import {
  activePlayer,
  canEndMakingTurn,
  canPassBlockedTurn,
  canTokenFillSlot,
  countRecipesByColor,
  describeToken,
  getPlayerByUid,
  getSelectedToken,
  submitCurrentGameAction,
  hasAvailableMarketPick,
  isPlacementStep,
  maxPlayerCountForMode,
  pendingSetupDraftPlayers,
  scoreGuestForPlayer,
  rivalGuestValues,
  setupDraftForPlayer,
  storageLimitForGame,
} from "./game/logic";
import type { LobbySettingsUpdate, PlayerProfileUpdate } from "./game/logic";
import { analyzeLearningOptionsAsync, chooseAiActionAsync, getAiTurnPlayer, openingDraftGuide, type LearningOption } from "./game/ai";
import { AI_DIFFICULTY_PROFILES, aiDifficultyProfile, normalizeAiDifficulty } from "./game/aiConfig";
import {
  SOLO_PACE_OPTIONS,
  createHundredPercentSoloProgress,
  aiDelayForPace,
  applySoloDecision,
  buildSoloPostgameReport,
  captureSoloAction,
  createSoloSession,
  currentAchievementId,
  editSoloAchievements,
  finalizeSoloMatch,
  loadSavedStage,
  resumableSoloCode,
  saveStageBookmark,
  loadSoloPreferences,
  loadSoloProgress,
  loadSoloSession,
  needsDecisionAnalysis,
  restoreSoloSession,
  saveSoloPreferences,
  saveSoloProgress,
  saveSoloSession,
  selectedSoloContent,
  soloMatchSeed,
  soloProgressWithActiveSession,
  unlockedSoloAchievements,
  type SoloAchievement,
  type SoloPostgameReport,
  type SoloPreferences,
  type SoloProgress,
  type SoloSession,
} from "./game/soloExperience";
import type {
  AiDifficulty,
  BoardColor,
  CharacterTokenId,
  CompletedRecipe,
  GameAction,
  GameMode,
  GameSnapshot,
  GuestCard,
  HelperType,
  IngredientType,
  IngredientToken,
  PlayerState,
  ProfileFlame,
  RecipeCard,
  RecipeSlot,
  RoomMember,
  RoomState,
  SweetColor,
  Token,
  TokenSource,
} from "./game/types";
import { createRoomStore, normalizeRoomCode, type OnlineTunnelStatus } from "./lib/roomStore";
import type { RoomPreviewInfo } from "./lib/p2pRoom";
import { DebugErrorBoundary } from "./components/DebugErrorBoundary";
import { RoomErrorBoundary } from "./components/RoomErrorBoundary";
import { MusicNote, MusicSettingsProvider, SoundSettingsControls } from "./components/CafeAudio";
import { useGameSfx, type GameSfxCue } from "./components/GameSfx";
import { CardMotionLayer } from "./components/CardMotionLayer";
import { DropPouch } from "./components/DropPouch";
import { MedalGlint, MedalHalo, ReadyCollectCue, RecipeFinishLayer } from "./components/GameMoments";
import { RecentActivity } from "./components/RecentActivity";
import { AchievementToast } from "./components/AchievementGallery";
import { Cottage, Charm } from "./cottage/Cottage";
import type { Destination as LandingDestination, View } from "./cottage/camera";
import { TableMenu } from "./components/MainMenuTitleScreen";
import { FREE_PLAY_RIVALS, TableSeats } from "./components/TableSeats";
import { useBossRush } from "./campaign/useBossRush";
import { PendingBorder } from "./components/PendingBorder";
import {
  createProfileAvatarFromFile,
  getStoredProfileAvatar,
  profileAvatarFromPreset,
  storeProfileAvatar,
  type ProfileAvatar,
} from "./components/profileAvatar";
import {
  BOARD_COLOR_OPTIONS,
  CHARACTER_TOKEN_OPTIONS,
  PROFILE_FLAME_OPTIONS,
  boardColorLabel,
  defaultBoardColorForSeat,
  defaultCharacterForSeat,
  firstAvailableBoardColor,
  isProfileFlame,
} from "./game/customization";
import { boxStyle, playerTargetBox, scoreTrackPoint, targetBox, type CalibrationBox } from "./game/boardCalibration";
import { recipeTargetBoxes } from "./game/alignmentCalibration";
import { aiSliderBox } from "./game/aiSliderCalibration";
import {
  listOpponentsInSeatOrder,
  resolvePerspectivePlayer,
} from "./game/perspective";
import {
  findRecipeGroupDropSlot,
  groupRecipeSlots,
  type RecipeSlotGroup as RequirementGroup,
} from "./game/recipeSlots";

const DISPLAY_NAME_KEY = "ksp-display-name";
const LAST_ROOM_KEY = "ksp-last-room";
const LAST_SOLO_GAME_KEY = "ksp-last-solo-game";
const THEME_KEY = "ksp-theme";
const CHRISTMAS_KEY = "ksp-cottage-christmas";
const WAITING_PIECES_KEY = "ksp-pending-puzzle-pieces";
const DEBUG_KEY = "ksp-debug";
const INGREDIENT_INTERACTION_KEY = "ksp-ingredient-interaction";
const EMPTY_COACH_OPTIONS: LearningOption[] = [];
const LEARNING_MODE_KEY = "ksp-learning-mode";
const PROFILE_FLAME_KEY = "ksp-profile-flame";
const LEGACY_SOUL_MELTER_EX_FLAMES_KEY = "ksp-soul-melter-ex-flames";
const TURN_WARNING_WINDOW_MS = 15_000;
const DECK_EMPTY_WARNING_MS = 6_000;
const TURN_DURATION_OPTIONS = [60_000, 90_000, 120_000, 135_000, 150_000, 180_000, 240_000, 300_000] as const;
const AI_LOBBY_BLURBS: Record<AiDifficulty, string> = {
  "sweet-breeze": "Makes simple, easygoing picks.",
  "mild-stroll": "Focuses on finishing its sweets.",
  "zesty-expedition": "Keeps several recipes open.",
  "spicy-adventure": "Goes for quick points.",
  "sizzling-threat": "Chains hearts and finishes fast.",
  "fiery-showdown": "Plans ahead with helpers.",
  "infernal-crisis": "Tries to block the leader.",
  "soul-melter": "Plans around every rival.",
  "soul-melter-ex": "Gets an extra market pick each turn.",
};
const roomStore = createRoomStore();

async function assignUniqueAiCharacters(
  roomCode: string,
  room: RoomState,
  assignments: ReadonlyMap<string, CharacterTokenId>,
): Promise<RoomState> {
  let configuredRoom = room;
  const pending = new Map(assignments);
  while (pending.size > 0) {
    let movedToDestination = false;
    for (const [playerUid, destination] of pending) {
      const destinationOccupied = configuredRoom.members.some((member, index) =>
        member.controller === "ai" &&
        member.uid !== playerUid &&
        (member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(index)) === destination,
      );
      if (destinationOccupied) {
        continue;
      }
      const memberIndex = configuredRoom.members.findIndex((member) => member.uid === playerUid);
      const member = configuredRoom.members[memberIndex];
      const currentCharacter = member?.avatarCharacter ?? member?.avatarHelper ?? defaultCharacterForSeat(memberIndex);
      if (currentCharacter !== destination) {
        configuredRoom = await roomStore.setLobbyCustomization(roomCode, playerUid, { character: destination });
      }
      pending.delete(playerUid);
      movedToDestination = true;
    }
    if (movedToDestination) {
      continue;
    }

    const cyclePlayerUid = pending.keys().next().value as string | undefined;
    const occupiedCharacters = new Set(
      configuredRoom.members
        .filter((member) => member.controller === "ai")
        .map((member, index) => member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(index)),
    );
    const spareCharacter = CHARACTER_TOKEN_OPTIONS.find((option) => !occupiedCharacters.has(option.id))?.id;
    if (!cyclePlayerUid || !spareCharacter) {
      throw new Error("The AI rivals need another unique character choice.");
    }
    configuredRoom = await roomStore.setLobbyCustomization(roomCode, cyclePlayerUid, { character: spareCharacter });
  }
  return configuredRoom;
}

const Collection = lazy(async () => {
  const module = await import("./campaign/Collection");
  return { default: module.Collection };
});

type RenderSaveEditor = (dismissSettings: () => void) => ReactNode;

const DebugOverlay = lazy(async () => {
  const module = await import("./components/DebugOverlay");
  return { default: module.DebugOverlay };
});

import { PartyRivals } from "./campaign/CrownCanvas";
import { StageSelect, StageDraft } from "./campaign/StageSelect";
import type { MapVisit } from "./campaign/trail/CampaignTrail";

const VoidLayer = lazy(() => import("./campaign/VoidDuel"));
const CrownLayer = lazy(() => import("./campaign/CrownDuel"));
const BossRush = lazy(() => import("./campaign/BossRush"));

const ManualModal = lazy(async () => {
  const module = await import("./components/ManualModal");
  return { default: module.ManualModal };
});

type AppStatus = "booting" | "ready" | "error";
type AppTheme = "day" | "night";
type IngredientInteractionMode = "drag" | "place";

type SelectedTokenView = NonNullable<ReturnType<typeof getSelectedToken>>;
type FloatingDragToken = {
  art: string;
  tokenId: string;
  x: number;
  y: number;
  size: number;
};
type IngredientDropTarget = {
  playerUid: string;
  recipeId: string;
  slotId: string;
  slotType: IngredientType;
};
type PendingCheatUndo = {
  action: GameAction;
  label: string;
};
const RoomPresentationContext = createContext<{ room: RoomState; onAction: (action: GameAction) => Promise<void> } | null>(null);

type PointerDragOptions = {
  onStart?: () => void;
  onHover?: (target: IngredientDropTarget | null) => void;
  art: string;
  enabled: boolean;
  immediate?: boolean;
  ingredientType?: IngredientType;
  tokenId: string;
  onDrop: (element: Element | null, suppressNextClick: () => void) => void;
};

function findSoundControl(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const control = target.closest<HTMLElement>('button, [role="button"], input[type="range"], select');
  return control?.matches(".book-detail") ? null : control;
}

function controlCue(control: HTMLElement): GameSfxCue {
  if (control.matches(".completed-sweets-fan-trigger, .cn, .guest-choice-card, .guest-deck-choice, .cheat-recipe-card")) {
    return "card";
  }
  if (control.matches(".token-button, .c6, .c3, .conversion-slot, .conversion-collect")) {
    return "token";
  }
  return "click";
}

function useOutsideDismiss(open: boolean, onDismiss: () => void, keepOnTable = false) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!keepOnTable && target instanceof Node && !rootRef.current?.contains(target)) {
        onDismiss();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onDismiss();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [onDismiss, open, keepOnTable]);

  return rootRef;
}

function useTokenPointerDrag() {
  const [dragToken, setDragToken] = useState<FloatingDragToken | null>(null);
  const suppressClick = useRef(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewFrameRef = useRef<number | null>(null);
  const latestPreviewPositionRef = useRef({ x: 0, y: 0 });
  const previewVisibleRef = useRef(false);

  const suppressNextClick = useCallback(() => {
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  }, []);

  const startDrag = useCallback((event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>, options: PointerDragOptions) => {
    if (!options.enabled) {
      return;
    }
    event.preventDefault();
    options.onStart?.();
    const origin = { x: event.clientX, y: event.clientY };
    const rect = event.currentTarget.getBoundingClientRect();
    const size = Math.max(1, Math.min(rect.width, rect.height));
    let moved = Boolean(options.immediate);
    let pointerY = event.clientY;
    let scrollFrame: number | null = null;
    let hoveredSlot: string | null = null;
    const showAt = (point: MouseEvent | PointerEvent | ReactMouseEvent<HTMLElement> | ReactPointerEvent<HTMLElement>) => {
      if (options.onHover) {
        const target = readIngredientDropTarget(document.elementFromPoint(point.clientX, point.clientY));
        const key = target ? `${target.playerUid}/${target.recipeId}/${target.slotId}` : null;
        if (key !== hoveredSlot) { hoveredSlot = key; options.onHover(target); }
      }
      if (options.ingredientType) {
        document.documentElement.dataset.heldIngredient = options.ingredientType;
      }
      latestPreviewPositionRef.current = { x: point.clientX, y: point.clientY };
      if (!previewVisibleRef.current) {
        previewVisibleRef.current = true;
        setDragToken({ art: options.art, tokenId: options.tokenId, x: point.clientX, y: point.clientY, size });
        return;
      }
      if (previewFrameRef.current === null) {
        previewFrameRef.current = window.requestAnimationFrame(() => {
          previewFrameRef.current = null;
          const preview = previewRef.current;
          if (!preview) {
            return;
          }
          const position = latestPreviewPositionRef.current;
          preview.style.left = `${position.x}px`;
          preview.style.top = `${position.y}px`;
        });
      }
    };
    const scrollAtEdge = () => {
      scrollFrame = null;
      if (!moved) {
        return;
      }
      const edge = Math.min(110, Math.max(70, window.innerHeight * 0.14));
      const topStrength = Math.max(0, edge - pointerY) / edge;
      const bottomStrength = Math.max(0, pointerY - (window.innerHeight - edge)) / edge;
      const delta = Math.round((bottomStrength - topStrength) * 22);
      if (delta !== 0) {
        window.scrollBy(0, delta);
        scrollFrame = window.requestAnimationFrame(scrollAtEdge);
      }
    };
    const queueEdgeScroll = () => {
      if (scrollFrame === null) {
        scrollFrame = window.requestAnimationFrame(scrollAtEdge);
      }
    };

    const usesPointerEvents = "pointerId" in event;
    if (usesPointerEvents) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (moved) {
      showAt(event);
    }

    const handleMove = (moveEvent: MouseEvent | PointerEvent) => {
      pointerY = moveEvent.clientY;
      if (!moved && Math.hypot(moveEvent.clientX - origin.x, moveEvent.clientY - origin.y) < 6) {
        return;
      }
      moved = true;
      showAt(moveEvent);
      queueEdgeScroll();
    };

    const cleanup = () => {
      if (hoveredSlot) options.onHover?.(null);
      window.removeEventListener(usesPointerEvents ? "pointermove" : "mousemove", handleMove);
      window.removeEventListener(usesPointerEvents ? "pointerup" : "mouseup", handleUp);
      if (usesPointerEvents) {
        window.removeEventListener("pointercancel", handleCancel);
      }
      if (scrollFrame !== null) {
        window.cancelAnimationFrame(scrollFrame);
      }
      if (previewFrameRef.current !== null) {
        window.cancelAnimationFrame(previewFrameRef.current);
        previewFrameRef.current = null;
      }
      if (options.ingredientType && document.documentElement.dataset.heldIngredient === options.ingredientType) {
        delete document.documentElement.dataset.heldIngredient;
      }
      previewVisibleRef.current = false;
      setDragToken(null);
    };
    const handleUp = (upEvent: MouseEvent | PointerEvent) => {
      cleanup();
      if (moved) {
        suppressNextClick();
        options.onDrop(document.elementFromPoint(upEvent.clientX, upEvent.clientY), suppressNextClick);
      }
    };
    const handleCancel = () => cleanup();

    window.addEventListener(usesPointerEvents ? "pointermove" : "mousemove", handleMove);
    window.addEventListener(usesPointerEvents ? "pointerup" : "mouseup", handleUp, { once: true });
    if (usesPointerEvents) {
      window.addEventListener("pointercancel", handleCancel, { once: true });
    }
  }, [suppressNextClick]);

  return { dragToken, previewRef, startDrag, suppressClick };
}

export default function App() {
  const sfx = useGameSfx();
  const [soloPlay, setSoloPlay] = useState(() => {
    const invitedRoom = normalizeRoomCode(new URLSearchParams(window.location.search).get("room") ?? "");
    return invitedRoom.length === 0;
  });
  const [onlineOrigin, setOnlineOrigin] = useState<string | null>(null);
  const [canHostOnline, setCanHostOnline] = useState(true);
  const [inviteKeyField, setInviteKeyField] = useState(() =>
    (new URLSearchParams(window.location.search).get("key") ?? "").trim(),
  );
  const [roomPreview, setRoomPreview] = useState<RoomPreviewInfo | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"connected" | "reconnecting">("connected");
  const [tunnelStatus, setTunnelStatus] = useState<OnlineTunnelStatus | null>(null);
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [profileAvatar, setProfileAvatar] = useState<ProfileAvatar>(() => getStoredProfileAvatar());
  const [profileFlame, setProfileFlame] = useState<ProfileFlame | null>(() => {
    const storedFlame = window.localStorage.getItem(PROFILE_FLAME_KEY);
    if (isProfileFlame(storedFlame)) return storedFlame;
    return window.localStorage.getItem(LEGACY_SOUL_MELTER_EX_FLAMES_KEY) === "true" ? "mythic" : null;
  });
  const [christmas, setChristmas] = useState(() => {
    try { return localStorage.getItem(CHRISTMAS_KEY) === "on"; }
    catch { return false; }
  });
  const toggleChristmas = useCallback(() => {
    setChristmas(!christmas);
    try { localStorage.setItem(CHRISTMAS_KEY, christmas ? "off" : "on"); }
    catch { /* The current visit still keeps the selection. */ }
  }, [christmas]);
  const [theme, setTheme] = useState<AppTheme>(() => {
    const initialTheme = document.documentElement.dataset.theme;
    if (initialTheme === "night" || initialTheme === "day") return initialTheme;
    const savedTheme = window.localStorage.getItem(THEME_KEY);
    if (savedTheme === "night" || savedTheme === "day") {
      return savedTheme;
    }
    if (savedTheme === "dark" || savedTheme === "light") {
      return savedTheme === "dark" ? "night" : "day";
    }
    return "day";
  });
  const [displayName, setDisplayName] = useState(() => window.localStorage.getItem(DISPLAY_NAME_KEY) ?? "");
  const [roomCodeField, setRoomCodeField] = useState(() =>
    normalizeRoomCode(new URLSearchParams(window.location.search).get("room") ?? ""));
  // The reveal belongs to this launch. Only the stage clear belongs in the save.
  const [mapReveal, setMapReveal] = useState<Stage["id"]>();
  const [albumVisit, setAlbumVisit] = useState<Stage["id"]>();
  const [activeRoomCode, setActiveRoomCode] = useState("");
  const [tableRoom, setRoom] = useState<RoomState | null>(null);
  const authoritativeRoom = useRef<RoomState | null>(null);
  const pendingVisual = useRef<{ action: GameAction; actorUid: string; code: string; turnStartedAt: number } | null>(null);
  const withPendingVisual = (next: RoomState | null) => {
    const pending = pendingVisual.current;
    if (!next || !pending || next.code !== pending.code || next.game?.turnStartedAt !== pending.turnStartedAt) return next;
    try { return { ...submitCurrentGameAction(next, pending.actorUid, pending.action, next.updatedAt), version: next.version }; }
    catch { return next; }
  };
  const optimisticAiDifficulties = useRef(new Map<string, AiDifficulty>());
  const aiDifficultyMutationSequence = useRef(0);
  const roomCodeRef = useRef(activeRoomCode);
  roomCodeRef.current = activeRoomCode;
  const receiveRoom = (next: RoomState | null) => {
    if (next && next.code !== roomCodeRef.current) return;
    authoritativeRoom.current = newerRoom(authoritativeRoom.current, next);
    setRoom(withPendingVisual(applyOptimisticAiDifficulties(authoritativeRoom.current, optimisticAiDifficulties.current)));
  };
  const [tableUid, setUid] = useState<string | null>(null);
  const [status, setStatus] = useState<AppStatus>("booting");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(() => window.localStorage.getItem(DEBUG_KEY) === "true");
  const [cheatMode, setCheatMode] = useState(false);
  const [pendingCheatUndo, setPendingCheatUndo] = useState<PendingCheatUndo | null>(null);
  const [ingredientInteractionMode, setIngredientInteractionMode] = useState<IngredientInteractionMode>(() =>
    window.localStorage.getItem(INGREDIENT_INTERACTION_KEY) === "drag" ? "drag" : "place",
  );
  // A world link opens the same map as the world tabs. It never starts a
  // match or changes which doors are available. Room invitations take priority.
  const [linkedStage] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const world = query.get("world");
    if (roomCodeField || !world) return undefined;
    const route = STAGES.filter(stage => String(stage.world) === world);
    return route.find(stage => String(stage.number) === query.get("stage")) ?? route[0];
  });
  const [soloPreferences, setSoloPreferences] = useState<SoloPreferences>(() => {
    const preferences = loadSoloPreferences();
    return linkedStage ? { ...preferences, route: "campaign", campaignId: linkedStage.id } : preferences;
  });
  const [soloProgress, setSoloProgress] = useState<SoloProgress>(() => {
    const progress = loadSoloProgress();
    // Before the collection existed, the current preset could predate its lock.
    if (profileAvatar.kind === "preset" && !canWear(progress, "character", profileAvatar.id)) {
      progress.carried.push("character/" + profileAvatar.id);
    }
    return progress;
  });
  const rushUnlocked = campaignComplete(soloProgress.stages);
  const [linkedRush] = useState(() => rushUnlocked && !roomCodeField && new URLSearchParams(window.location.search).get("rush") === "1");
  const rush = useBossRush(linkedRush, freshSoloSeed, setError);
  const { room: rushRoom, act: actInRush, close: closeRush } = rush;
  const room = rushRoom ?? tableRoom;
  const uid = rushRoom?.hostUid ?? tableUid;
  const [lastSoloCode, setResumeCode] = useState(() =>
    normalizeRoomCode(window.localStorage.getItem(LAST_SOLO_GAME_KEY) ?? ""));
  const [bookmark, setSavedStage] = useState(() => loadSavedStage(lastSoloCode, soloProgress.stages));
  const resumeCode = useMemo(() => resumableSoloCode(lastSoloCode, soloProgress.stages),
    [lastSoloCode, soloProgress.stages]);
  const savedStage = bookmark && available(soloProgress.stages, bookmark.stage) ? bookmark : null;
  const continueCode = resumeCode || savedStage?.code;
  // Retire stale shortcuts so unlocking a door later won't resurrect an old match.
  useEffect(() => {
    if (lastSoloCode && !resumeCode) setResumeCode("");
    if (bookmark && !savedStage) setSavedStage(null);
  }, [lastSoloCode, resumeCode, bookmark, savedStage]);
  const wardrobe = useWardrobe(soloProgress);
  const { board: preferredBoard, pin: profilePin } = wardrobe.gear;
  const continueSolo = (code: string) => {
    const saved = loadSoloSession(code);
    const stage = saved?.route === "campaign" ? stageById(saved.contentId) : undefined;
    if (stage && !available(soloProgress.stages, stage)) return;
    setSoloPreferences(current => ({
      ...current,
      route: stage ? "campaign" : saved?.route === "challenge" ? "challenge" : "free",
      campaignId: stage?.id ?? current.campaignId,
    }));
    setError(null);
    setSoloPlay(true);
    setActiveRoomCode(code);
  };
  const [goalRequest, requestGoal] = useState<{ id: string } | null>(null);
  const [soloSession, setSoloSession] = useState<SoloSession | null>(null);
  // Review replies update the session without restarting the rival's AI timer.
  const reviewSession = useRef(soloSession);
  useLayoutEffect(()=>{ reviewSession.current = soloSession; },[soloSession]);
  const [landingDestination, setLandingDestination] = useState<LandingDestination>(
    roomCodeField ? "party" : linkedRush ? "menu" : linkedStage ? "campaign" : "home",
  );
  const [arrived, setArrived] = useState<View | null>("home");
  const [jukeboxVisit, setJukeboxVisit] = useState<"open" | "returning" | null>(null);
  const previousAwards = useRef(soloProgress);
  const [achievementNotice, setAchievementNotice] = useState<{
    goals: SoloAchievement[]; reward?: Souvenir; fromEditor: boolean; key: number;
  } | null>(null);
  const [pendingMuralRevealIds, setPendingMuralRevealIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(WAITING_PIECES_KEY) ?? "[]");
      if (Array.isArray(saved)) {
        const ids = saved.filter((item): item is string => typeof item === "string").map(currentAchievementId);
        return [...new Set(ids.filter(id => soloProgress.unlockedAchievementIds.includes(id)))];
      }
    } catch { /* Old saves already have their earned pieces in place. */ }
    return [];
  });
  useEffect(() => {
    try { localStorage.setItem(WAITING_PIECES_KEY, JSON.stringify(pendingMuralRevealIds)); }
    catch { /* The in-memory queue works even if storage is full. */ }
  }, [pendingMuralRevealIds]);
  const [learningMode, setLearningMode] = useState(() => {
    const stored = window.localStorage.getItem(LEARNING_MODE_KEY);
    return stored === null ? soloPreferences.adaptiveCoach : stored === "true";
  });

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      roomStore.initialize(),
      roomStore.canHost ? roomStore.canHost().catch(() => true) : Promise.resolve(true),
    ])
      .then(([nextUid, hostCapable]) => {
        if (cancelled) {
          return;
        }
        setUid(nextUid);
        setCanHostOnline(hostCapable);
        setStatus("ready");
      })
      .catch((nextError: Error) => {
        if (cancelled) {
          return;
        }
        setStatus("error");
        setError(nextError.message);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!roomStore.subscribeConnectionStatus) return;
    return roomStore.subscribeConnectionStatus(setConnectionStatus);
  }, []);

  useEffect(() => {
    if (status !== "ready" || activeRoomCode || canHostOnline) {
      setRoomPreview(null);
      setPreviewLoading(false);
      return;
    }
    const code = normalizeRoomCode(roomCodeField);
    if (code.length < 3 || !roomStore.getRoomPreview) {
      setRoomPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    void roomStore
      .getRoomPreview(code, inviteKeyField || undefined)
      .then((preview) => {
        if (cancelled) return;
        setRoomPreview(preview);
        if (preview.alreadySeated) {
          setSoloPlay(false);
          setActiveRoomCode(preview.code);
        }
      })
      .catch((nextError: Error) => {
        if (cancelled) return;
        setRoomPreview(null);
        setError(nextError.message);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRoomCode, canHostOnline, inviteKeyField, roomCodeField, status]);

  useEffect(() => {
    window.localStorage.setItem(DISPLAY_NAME_KEY, displayName);
  }, [displayName]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === "night" ? "dark" : "light";
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Keep the selected theme usable when browser storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem(DEBUG_KEY, String(debugOpen));
  }, [debugOpen]);

  useEffect(() => {
    window.localStorage.setItem(INGREDIENT_INTERACTION_KEY, ingredientInteractionMode);
    document.documentElement.dataset.ingredientInteraction = ingredientInteractionMode;
  }, [ingredientInteractionMode]);

  useEffect(() => {
    saveSoloPreferences(soloPreferences);
  }, [soloPreferences]);

  useEffect(() => {
    window.localStorage.setItem(LEARNING_MODE_KEY, String(learningMode));
  }, [learningMode]);

  useEffect(() => {
    if (profileFlame) window.localStorage.setItem(PROFILE_FLAME_KEY, profileFlame);
    else window.localStorage.removeItem(PROFILE_FLAME_KEY);
    window.localStorage.removeItem(LEGACY_SOUL_MELTER_EX_FLAMES_KEY);
  }, [profileFlame]);

  useEffect(() => {
    if (!saveSoloProgress(soloProgress)) {
      setError("Progress is only stored for this visit. Free up browser storage to save your stages and rewards.");
    }
  }, [soloProgress]);

  useEffect(() => {
    if (!saveStageBookmark(savedStage) && savedStage) {
      setError("The browser could not save your stage. Free up storage before leaving the game.");
    }
  }, [savedStage]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const lastSessionKey = soloPlay ? LAST_SOLO_GAME_KEY : LAST_ROOM_KEY;
    if (activeRoomCode) {
      try {
        window.localStorage.setItem(lastSessionKey, activeRoomCode);
      } catch {
        setError("Couldn’t save the shortcut to this table. Check browser storage before leaving.");
      }
      if (soloPlay) setResumeCode("");
      if (!soloPlay) {
        url.searchParams.set("room", activeRoomCode);
      }
    } else if (!resumeCode || !soloPlay) {
      window.localStorage.removeItem(lastSessionKey);
    }
    if (soloPlay || (!activeRoomCode && (canHostOnline || !roomCodeField))) {
      url.searchParams.delete("room");
      url.searchParams.delete("key");
    }
    window.history.replaceState(window.history.state, "", url);
  }, [activeRoomCode, canHostOnline, roomCodeField, soloPlay, resumeCode]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (linkedStage) url.searchParams.delete("stage");
    url.searchParams.delete("rush");
    url.searchParams.delete("world");
    window.history.replaceState(
      { ...(window.history.state ?? {}), kspJukebox: false, kspLandingDestination: linkedRush ? "menu" : linkedStage ? "campaign" : "home" },
      "",
      url,
    );
  }, [linkedStage, linkedRush]);

  useEffect(() => {
    if (!activeRoomCode) {
      setRoom(null);
      return;
    }

    let live = true;
    const unsubscribe = roomStore.subscribe(activeRoomCode, (nextRoom, unavailable, reason) => {
      if (!live || activeRoomCode !== roomCodeRef.current) {
        return;
      }
      // A recovered table can predate its session metadata. Check the actual deal
      // against the clears at entry, even when Continue had no stage ID to check.
      const stage = nextRoom?.settings.mode === "solo" ? stageById(nextRoom.game?.campaign?.id) : undefined;
      if (stage && !available(soloProgress.stages, stage)) {
        nextRoom = null;
        unavailable = false;
        reason = "This stage is locked. Clear stage " + nextStage(soloProgress.stages).number + " first.";
      }
      authoritativeRoom.current = newerRoom(authoritativeRoom.current, nextRoom);
      setRoom(withPendingVisual(applyOptimisticAiDifficulties(authoritativeRoom.current, optimisticAiDifficulties.current)));
      if (nextRoom) {
        setSoloPlay(nextRoom.settings.mode === "solo");
        if (nextRoom.inviteKey) {
          setInviteKeyField(nextRoom.inviteKey);
        }
      }
      if (activeRoomCode && nextRoom === null) {
        // An unreachable host may still have a valid game.
        if (!unavailable) setSavedStage(current => current?.code === activeRoomCode ? null : current);
        else if (soloPlay) setResumeCode(activeRoomCode);
        setActiveRoomCode("");
        if (canHostOnline) setRoomCodeField("");
        setLandingDestination(canHostOnline ? "home" : "party");
        setError(reason ?? (unavailable ? "Couldn’t reach the host. Try again when it is available." : null));
        if (!soloPlay) {
          void roomStore.initialize().then(setUid).catch(() => undefined);
        }
      }
    });

    return () => {
      live = false;
      unsubscribe();
    };
  }, [activeRoomCode, canHostOnline]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timeout = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  useEffect(() => {
    if (!linkCopied) {
      return;
    }
    const timeout = window.setTimeout(() => setLinkCopied(false), 1800);
    return () => window.clearTimeout(timeout);
  }, [linkCopied]);

  useEffect(() => {
    if (soloPlay || !activeRoomCode || !canHostOnline || !roomStore.getOnlineStatus) {
      return;
    }
    if (!tunnelBusy && !onlineOrigin && tunnelStatus?.state !== "error") {
      return;
    }
    let cancelled = false;
    const pollStatus = () => {
      void roomStore
        .getOnlineStatus?.()
        .then((next) => {
          if (cancelled) return;
          setTunnelStatus(next);
          if (next.publicOrigin && next.state === "ready") {
            setOnlineOrigin(next.publicOrigin);
          }
        })
        .catch(() => undefined);
    };
    pollStatus();
    const interval = window.setInterval(pollStatus, tunnelBusy ? 900 : 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeRoomCode, canHostOnline, onlineOrigin, soloPlay, tunnelBusy, tunnelStatus?.state]);

  const game = room?.game ?? null;
  // Keep the boss scenery through guest invitations, without bringing
  // the battle controls, entrance or attacks into the party.
  const voidField = isVoidDuel(game);
  const crownField = crownBattle(game);
  const inVoid = game?.phase !== "party" && voidField;
  const crown = game?.phase === "party" ? null : crownField;
  const homecoming = inVoid && game && isBossParty(game) && bossPartyResult(game) === "win";
  const arena = homecoming ? "grove" : voidField ? "void" : game?.campaign?.crown?.arena;
  const bossMusicLocked = !!(arena || game?.campaign?.rush || isBossParty(game));
  const atJukebox = jukeboxVisit === "open" && !bossMusicLocked;
  const { frame: impact, detail: finalHit } = useBossImpact(game, room?.lastAction?.action);
  const activeStage = stageById(game?.campaign?.id);
  useEffect(() => {
    if (!activeRoomCode || !activeStage || !soloPlay) return;
    if (game?.phase === "finished") {
      setSavedStage(current => current?.code === activeRoomCode ? null : current);
    } else {
      setSavedStage(current => current?.code === activeRoomCode && current.stage === activeStage
        ? current : { code: activeRoomCode, stage: activeStage });
    }
  }, [activeRoomCode, activeStage, game?.phase, soloPlay]);
  const hotseat = soloPlay;
  const {
    isDraftTurn,
    isHost,
    isMyTurn,
    me,
    myPlayer,
    placementStep,
    selectedToken,
  } = useMemo(() => {
    const liveSelection = room ? selectedRoomIngredient(room) : null;
    const nextMe = room?.members.find((member) => member.uid === uid) ?? null;
    const nextMyPlayer = game && uid ? getPlayerByUid(game, uid) : null;
    const nextCurrentPlayer = game ? activePlayer(game) : null;
    const nextSetupDraft = game && uid ? setupDraftForPlayer(game, uid) : null;
    return {
      isDraftTurn: Boolean(nextSetupDraft && !nextSetupDraft.confirmed),
      isHost: Boolean(room && uid && room.hostUid === uid),
      isMyTurn: Boolean(game && ((hotseat && nextCurrentPlayer?.controller === "human") || (uid && nextCurrentPlayer?.uid === uid))),
      me: nextMe,
      myPlayer: nextMyPlayer,
      placementStep: game ? isPlacementStep(game) : false,
      selectedToken: liveSelection && liveSelection.source !== "market" ? { ...liveSelection, source: liveSelection.source } : room?.selection === undefined && game ? getSelectedToken(game) : null,
    };
  }, [game, hotseat, room, uid]);
  const persistedSoloSession = useMemo(
    () => activeRoomCode ? loadSoloSession(activeRoomCode) : null,
    [activeRoomCode],
  );
  const activeSoloRoute = soloSession?.route ?? persistedSoloSession?.route ?? soloPreferences.route;
  // A restored game may have reached the door on a previous build. Show
  // the entrance on its first visit to the Void, then remember Skip/finish.
  const encounter = soloSession?.seed === game?.initialSeed ? soloSession : persistedSoloSession;
  const enteringVoid = inVoid && game?.phase !== "finished"
    && !(rushRoom ? game?.campaign?.rush?.entranceSeen : encounter?.seed === game?.initialSeed && encounter?.voidEntranceSeen);
  const enteringCrown = !!crown && !rushRoom && game?.phase !== "finished"
    && !(encounter?.seed === game?.initialSeed && encounter?.crownEntranceSeen);
  const finishEntrance = () => {
    if (rushRoom) return rush.finishEntrance();
    if (!encounter || encounter.seed !== game?.initialSeed) return;
    const seen = { ...encounter, ...(inVoid ? { voidEntranceSeen:true } : { crownEntranceSeen:true }) };
    saveSoloSession(activeRoomCode, seen);
    setSoloSession(seen);
  };
  const campaignPlay = soloPlay && (game ? Boolean(activeStage) : activeSoloRoute === "campaign");
  const learningAllowed = !campaignPlay;
  const currentStage = useMemo(
    () => campaignPlay && game && myPlayer ? stageStatus(game, myPlayer, soloSession?.metrics, soloProgress.stages) : null,
    [campaignPlay, game, myPlayer, soloSession?.metrics, soloProgress.stages],
  );
  const learningAvailable = Boolean(
    game
    && room?.settings.mode === "solo"
    && learningAllowed
    && room.members.filter((member) => member.controller === "human").length === 1,
  );
  const activeLearningMode = learningAvailable && learningMode;
  const achievementProgress = useMemo(
    () => rushRoom ? soloProgress : soloProgressWithActiveSession(soloProgress, soloSession, game, myPlayer?.uid ?? null, activeRoomCode),
    [activeRoomCode, game, myPlayer?.uid, soloProgress, soloSession, rushRoom],
  );
  const announceAchievements = useCallback((progress: SoloProgress, source: "play" | "edit" | "reset") => {
    const unlocked = unlockedSoloAchievements(progress);
    const previous = previousAwards.current;
    const known = new Set(previous.unlockedAchievementIds);
    const fresh = unlocked.filter(goal => source === "reset" || !known.has(goal.id));
    const earned = new Set(unlocked.map(goal => goal.id));
    const next = { ...progress, unlockedAchievementIds: [...earned] };
    // A kept puzzle piece can earn a new pin on its own.
    // Campaign pins come first, even in a big batch on the final turn.
    const reward = PRIZES.find(item => !owns(previous, item) && owns(next, item));
    if (source === "play" && !fresh.length && !reward) return { unlocked, fresh };
    previousAwards.current = next;
    setPendingMuralRevealIds(ids => {
      const waiting = source === "reset" ? [] : ids.filter(id => earned.has(id));
      return [...new Set([...waiting, ...fresh.map(goal => goal.id)])];
    });
    setAchievementNotice(current => {
      if (!fresh.length && !reward) return current?.goals.every(goal => earned.has(goal.id)) ? current : null;
      // Consecutive saves each get a fresh animation, even during another toast.
      const group = source === "play" && current && !current.fromEditor;
      const goals = group ? [...current.goals, ...fresh] : fresh;
      const featured = group && current.reward?.source.kind === "stage" ? current.reward
        : reward ?? (group ? current.reward : undefined);
      return { goals, reward: featured, fromEditor: source !== "play", key: (current?.key ?? 0) + 1 };
    });
    return { unlocked, fresh };
  }, []);
  // StageRewards already presents the full prize list on the scorecard.
  // Retire the duplicate immediately so it cannot follow us back to the map.
  const showingRewards = !!currentStage && game?.phase === "finished" && !achievementNotice?.fromEditor;
  const visibleNotice = !showingRewards && (achievementNotice?.fromEditor || (!inVoid && !crown) || (game?.phase === "finished" && !impact))
    ? achievementNotice : null;
  useEffect(() => {
    if (showingRewards && achievementNotice) setAchievementNotice(null);
  }, [showingRewards, achievementNotice]);
  useEffect(() => {
    if (!visibleNotice) return;
    const timeout = window.setTimeout(() => setAchievementNotice(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [visibleNotice]);
  useEffect(() => {
    const { unlocked } = announceAchievements(achievementProgress, "play");
    setSoloProgress((current) => {
      // Keep the counters behind an earned prize visible after Save & exit.
      // Finished tables are committed together with their results below.
      const next = current === soloProgress && currentStage && game?.phase !== "finished"
        ? achievementProgress : current;
      const savedIds = new Set(next.unlockedAchievementIds);
      let changed = false;
      for (const achievement of unlocked) {
        if (savedIds.has(achievement.id)) continue;
        savedIds.add(achievement.id);
        changed = true;
      }
      return changed ? { ...next, unlockedAchievementIds: [...savedIds] } : next;
    });
  }, [achievementProgress, announceAchievements, currentStage, game?.phase, soloProgress]);
  const previousAction = useRef<{ code: string; id?: string } | null>(null);
  const previousError = useRef<string | null>(null);
  const previousPhase = useRef<GameSnapshot["phase"] | null>(null);
  const soloReport = useMemo(
    () => game?.phase === "finished" && myPlayer && !rushRoom ? buildSoloPostgameReport(game, myPlayer.uid, soloSession) : null,
    [game, myPlayer, soloSession, rushRoom],
  );
  const [analysis, setAnalysis] = useState<{ game: GameSnapshot; options: LearningOption[] } | null>(null);
  // Never compare a move against a worker reply from the previous position.
  const learningOptions = analysis?.game === game ? analysis.options : EMPTY_COACH_OPTIONS;
  useEffect(() => {
    if (!game || !activeLearningMode || !(game.phase === "openingDraft" ? isDraftTurn : isMyTurn) || game.phase === "finished") {
      setAnalysis(null);
      return;
    }
    let cancelled = false;
    // The shared draft projects a CPU until all CPUs finish. Coach the local hand independently.
    const draft = game.phase === "openingDraft" && uid ? setupDraftForPlayer(game, uid) : null;
    const playerIndex = game.players.findIndex(player => player.uid === uid);
    const perspective = draft && game.setupDraft && playerIndex >= 0
      ? { ...game, currentPlayerIndex: playerIndex, setupDraft: {
          ...game.setupDraft, playerIndex, choices: draft.choices, selectedIds: draft.selectedIds,
        } }
      : game;
    void analyzeLearningOptionsAsync(perspective).then((options) => {
      if (!cancelled) setAnalysis({ game, options });
    });
    return () => { cancelled = true; };
  }, [activeLearningMode, game, isMyTurn, isDraftTurn, uid]);
  useEffect(() => {
    if (!learningAvailable) return;
    const handleLearningShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isTyping = target instanceof HTMLElement
        && (target.matches("input, textarea, select") || target.isContentEditable);
      if (isTyping || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.key.toLowerCase() !== "l") return;
      event.preventDefault();
      setLearningMode((enabled) => !enabled);
    };
    window.addEventListener("keydown", handleLearningShortcut);
    return () => window.removeEventListener("keydown", handleLearningShortcut);
  }, [learningAvailable]);

  // A pin or portrait may have changed while a solo table was parked.
  // Refresh once on entry, without altering its board or opening hand.
  useEffect(() => {
    if (!soloPlay || !activeRoomCode || room?.code !== activeRoomCode || !me || me.uid !== room.hostUid) return;
    const sameFace = profileAvatar.kind === "custom" ? me.avatarImage === profileAvatar.src
      : !me.avatarImage && me.avatarCharacter === profileAvatar.id;
    if (sameFace && (me.profilePin ?? null) === profilePin) return;
    void roomStore.setPlayerProfile(activeRoomCode, { ...liveProfileForAvatar(profileAvatar), profilePin })
      .then(receiveRoom)
      .catch(() => { if (roomCodeRef.current === activeRoomCode) setError("Couldn’t refresh your profile at this table."); });
  }, [activeRoomCode, room?.code, room?.createdAt, me?.uid, soloPlay]);

  useEffect(() => {
    if (!soloPlay || !activeRoomCode || !game) {
      setSoloSession(null);
      return;
    }
    const restored = restoreSoloSession(activeRoomCode, game, soloProgress, soloPreferences, room?.createdAt);
    saveSoloSession(activeRoomCode, restored);
    setSoloSession(restored);
    setSoloPreferences(current => {
      const campaignId = activeStage?.id ?? current.campaignId;
      return current.route === restored.route && current.campaignId === campaignId
        ? current : { ...current, route: restored.route, campaignId };
    });
  }, [activeRoomCode, game?.initialSeed, game?.campaign?.id, room?.createdAt, soloPlay]);

  useEffect(() => {
    if (!soloPlay || !activeRoomCode || game?.phase !== "finished" || !myPlayer || !soloSession || soloSession.finalized) {
      return;
    }
    if (soloSession.seed !== game.initialSeed) return;
    const finalized = finalizeSoloMatch(soloProgress, soloSession, game, myPlayer.uid, activeRoomCode);
    if (saveSoloProgress(finalized.progress)) saveSoloSession(activeRoomCode, finalized.session);
    setSoloSession(finalized.session);
    setSoloProgress(finalized.progress);
  }, [activeRoomCode, game, myPlayer, soloPlay, soloProgress, soloSession]);

  useEffect(() => {
    const playForControl = (control: HTMLElement) => {
      if (control.matches(":disabled, [data-walk]") || control.getAttribute("aria-disabled") === "true") {
        return;
      }
      const explicitCue = control.dataset.sfx as GameSfxCue | undefined;
      const cue = explicitCue ?? controlCue(control);
      if (inVoid && !cue.startsWith("void-")) sfx.play("card", { volume: .28, pitch: .63 });
      else sfx.play(cue, cue === "roulette" ? { duration: 0.72, volume: 0.78 } : { volume: cue === "hover" ? 0.36 : 0.66 });
    };
    const onPointerOver = (event: PointerEvent) => {
      const control = findSoundControl(event.target);
      const previousControl = findSoundControl(event.relatedTarget);
      if (
        !control ||
        control.matches(":disabled, [data-walk]") ||
        control.getAttribute("aria-disabled") === "true" ||
        control === previousControl ||
        control.contains(previousControl)
      ) {
        return;
      }
      if (!inVoid) sfx.play("hover", { volume: 0.32 });
    };
    const onPointerDown = (event: PointerEvent) => {
      const control = findSoundControl(event.target);
      if (control) {
        playForControl(control);
      }
    };
    const onKeyboardClick = (event: MouseEvent) => {
      if (event.detail !== 0) {
        return;
      }
      const control = findSoundControl(event.target);
      if (control) {
        playForControl(control);
      }
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onKeyboardClick, true);
    return () => {
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onKeyboardClick, true);
    };
  }, [sfx, inVoid]);

  useEffect(() => {
    const previous = previousAction.current;
    previousAction.current = room ? { code: room.code, id: room.lastAction?.id } : null;
    if (previous?.code === room?.code && room?.lastAction && previous?.id !== room.lastAction.id && room.lastAction.players.some(player => player.completed > 0)) {
      if (!inVoid) sfx.play("success", { volume: 0.82 });
    }
  }, [room?.code, room?.lastAction, sfx, inVoid]);

  useEffect(() => {
    if (error && error !== previousError.current) {
      sfx.play("error", { volume: 0.68 });
    }
    previousError.current = error;
  }, [error, sfx]);

  useEffect(() => {
    const phase = game?.phase ?? null;
    // A campaign victory in the Void plays its fanfare after the epilogue.
    if ((!inVoid || (isBossParty(game) && !currentStage?.goal.done)) && !game?.campaign?.crown && previousPhase.current && previousPhase.current !== "finished" && phase === "finished") {
      if (currentStage && !currentStage.goal.done) sfx.play("stage-retry", { volume: .75 });
      else sfx.play("victory", { volume: .94 });
    }
    previousPhase.current = phase;
  }, [currentStage, game?.phase, game?.campaign?.partyBoss, game?.campaign?.crown, sfx, inVoid]);

  const runRoomTask = useCallback(async (task: () => Promise<void>): Promise<boolean> => {
    setError(null);
    try {
      await task();
      return true;
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Something went sideways.");
      return false;
    }
  }, []);

  const runWithBusy = useCallback(async (task: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    try {
      return await runRoomTask(task);
    } finally {
      setBusy(false);
    }
  }, [runRoomTask]);

  const configureAndStartSoloMatch = useCallback(async (
    roomCode: string,
    preferences: SoloPreferences,
    lobbyRoom?: RoomState,
  ) => {
    const content = selectedSoloContent(preferences);
    const stage = preferences.route === "campaign" ? stageById(preferences.campaignId) : undefined;
    if (preferences.route === "campaign" && (!stage || !available(soloProgress.stages, stage))) {
      throw new Error("Choose an open stage.");
    }
    let configuredRoom = lobbyRoom
      ?? await roomStore.setGameMode(roomCode, content?.gameMode ?? "classic");
    if (stage?.arena || stage?.id==="dark") await roomStore.prepareBoss?.(configuredRoom, stage.id);
    if (content && configuredRoom.gameMode !== content.gameMode) {
      configuredRoom = await roomStore.setGameMode(roomCode, content.gameMode);
    }
    if (content && roomStore.setAiPlayerCount) {
      configuredRoom = await roomStore.setAiPlayerCount(roomCode, content.totalPlayers);
    }
    if (content) {
      const rivals = configuredRoom.members.filter((member) => member.controller === "ai");
      configuredRoom = await assignUniqueAiCharacters(
        roomCode,
        configuredRoom,
        new Map(
          rivals.flatMap((rival, rivalIndex) => {
            const campaignCharacter = content.rivals?.[rivalIndex];
            return campaignCharacter ? [[rival.uid, campaignCharacter] as const] : [];
          }),
        ),
      );
      for (const rival of rivals) {
        if (roomStore.setAiDifficulty) {
          configuredRoom = await roomStore.setAiDifficulty(roomCode, rival.uid, content.difficulty);
        }
      }
    }
    const seed = soloMatchSeed(preferences) ?? freshSoloSeed();
    const session = createSoloSession(preferences, seed, soloProgress);
    if (!saveSoloSession(roomCode, session) && stage && savedStage && savedStage.code !== roomCode) {
      throw new Error("Couldn't save a new game. Your previous match is still available.");
    }
    try {
      const wounds = stage?.arena || stage?.id==="dark" ? brokenLinks(soloProgress.stages) : undefined;
      const started = await roomStore.startGame(roomCode, configuredRoom.gameMode, seed, stage?.id, wounds);
      // Replays reuse this room. Apply the new snapshot before clearing busy
      // even when the room subscription is still reporting an empty lobby.
      if (stage && started.game?.campaign?.id !== stage.id) throw new Error("The stage could not open. Please try again.");
      if (lobbyRoom) {
        receiveRoom(started);
        setSoloSession(session);
      }
      return { started, session };
    } catch (error) {
      saveSoloSession(roomCode, null);
      throw error;
    }
  }, [savedStage, soloProgress]);

  const handleCreateRoom = useCallback(async (
    playMode: "solo" | "multiplayer" = "solo",
    preferences: SoloPreferences = soloPreferences,
  ) => {
    await runWithBusy(async () => {
      const freePlay = playMode === "solo" && !selectedSoloContent(preferences);
      const customCode = playMode === "multiplayer" ? normalizeRoomCode(roomCodeField) : "";
      const result = await roomStore.createRoom(
        displayName,
        freePlay ? "extended" : "classic",
        playMode,
        customCode,
        initialProfileForAvatar(profileAvatar, profileFlame, profilePin, preferredBoard),
      );
      if (playMode === "solo" && preferences.route === "campaign") {
        let prepared;
        try {
          prepared = await configureAndStartSoloMatch(result.code, preferences);
          if (savedStage && savedStage.code !== result.code) {
            const bookmark = { code: result.code, stage: stageById(preferences.campaignId)! };
            roomStore.flushRoom?.(result.code);
            if (!saveStageBookmark(bookmark)) throw new Error("Couldn't replace the save. Your previous game is still available.");
            setSavedStage(bookmark);
          }
        } catch (error) {
          saveSoloSession(result.code, null);
          await roomStore.leaveRoom(result.code).catch(() => undefined);
          throw error;
        }
        // Only discard a replaced save once its successor is playable.
        if (savedStage && savedStage.code !== result.code) {
          const old = loadSoloSession(savedStage.code);
          if (old?.route === "campaign" && old.contentId === savedStage.stage.id && !old.finalized) {
            saveSoloSession(savedStage.code, null);
            await roomStore.leaveRoom(savedStage.code).catch(() => undefined);
          }
        }
        // Commit the opening hand with the room code after any save replacement succeeds.
        authoritativeRoom.current = prepared.started;
        setRoom(prepared.started);
        setSoloSession(prepared.session);
      } else if (roomStore.setAiPlayerCount) {
        const lobby = await roomStore.setAiPlayerCount(result.code, freePlay ? 4 : 2);
        if (freePlay) {
          const rivals = lobby.members.filter(member => member.controller === "ai");
          await assignUniqueAiCharacters(result.code, lobby,
            new Map(rivals.map((member, index) => [member.uid, FREE_PLAY_RIVALS[index]])));
        }
      }
      setUid(result.uid);
      setSoloPlay(playMode === "solo");
      setInviteKeyField(result.inviteKey ?? "");
      setRoomCodeField(result.code);
      setActiveRoomCode(result.code);
    });
  }, [configureAndStartSoloMatch, displayName, profileAvatar, profileFlame, profilePin, preferredBoard, roomCodeField, runWithBusy, savedStage, soloPreferences]);

  const handleJoinRoom = useCallback(async () => {
    const trimmed = roomCodeField.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        setError("Paste a valid invite link or enter a 5-character room code.");
        return;
      }
      const isSafeLink =
        parsed.protocol === "https:" ||
        (parsed.protocol === "http:" && ["127.0.0.1", "localhost"].includes(parsed.hostname));
      if (!isSafeLink || normalizeRoomCode(parsed.searchParams.get("room") ?? "").length < 3) {
        setError("That invite link is missing a valid room code.");
        return;
      }
      window.location.assign(parsed.toString());
      return;
    }
    const normalized = normalizeRoomCode(trimmed);
    await runWithBusy(async () => {
      const result = await roomStore.joinRoom(
        normalized,
        displayName,
        initialProfileForAvatar(profileAvatar, profileFlame, profilePin, preferredBoard),
        inviteKeyField || undefined,
      );
      setUid(result.uid);
      setSoloPlay(false);
      setRoomCodeField(result.code);
      setActiveRoomCode(result.code);
    });
  }, [displayName, inviteKeyField, profileAvatar, profileFlame, profilePin, preferredBoard, roomCodeField, runWithBusy]);

  const handleStartGame = useCallback(async () => {
    if (!activeRoomCode || !room) {
      return;
    }
    await runWithBusy(async () => {
      if (soloPlay) {
        await configureAndStartSoloMatch(activeRoomCode, soloPreferences, room);
        return;
      }
      receiveRoom(await roomStore.startGame(activeRoomCode, room.gameMode));
    });
  }, [activeRoomCode, configureAndStartSoloMatch, room, runWithBusy, soloPlay, soloPreferences]);

  const handleReturnToCampaignMenu = useCallback(async () => {
    const roomCodeToLeave = activeRoomCode;
    roomCodeRef.current = "";
    setRoom(null);
    setActiveRoomCode("");
    setRoomCodeField("");
    const stage = stageById(game?.campaign?.id);
    setSavedStage(current => current?.code === roomCodeToLeave ? null : current);
    if (stage) {
      const won = game?.phase === "finished" && currentStage?.goal.done;
      const firstClear = won && !game.campaign?.rush &&
        !soloSession?.previouslyCleared && soloProgress.stages[stage.id]?.cleared;
      setMapReveal(firstClear ? stage.id : undefined);
      const selected = won && !(firstClear && hasReveal(stage)) ? nextStage(soloProgress.stages, stage) : stage;
      setSoloPreferences(current => ({ ...current, route: "campaign", campaignId: selected.id }));
    }
    setLandingDestination("campaign");
    setSoloPlay(true);
    window.history.replaceState(
      { ...(window.history.state ?? {}), kspLandingDestination: "campaign" },
      "",
      window.location.href,
    );
    window.localStorage.removeItem(LAST_SOLO_GAME_KEY);

    if (roomCodeToLeave) {
      saveSoloSession(roomCodeToLeave, null);
      await roomStore.leaveRoom(roomCodeToLeave).catch(() => undefined);
    }
  }, [activeRoomCode, currentStage, game, soloProgress.stages, soloSession?.previouslyCleared]);

  // Replays and Choose Next Game both reuse the old seats. Apply any board
  // picked at results to the human seat as soon as it can be edited again.
  const reopenTable = useCallback(async () => {
    let lobby = await roomStore.returnToLobby(activeRoomCode);
    if (!soloPlay || !preferredBoard) return lobby;
    // A board chosen at the result screen belongs to the player on the
    // replay. Vacate it before the lobby enforces unique seat colours.
    if (game?.campaign?.crown?.arena==="grove" && lobby.members[1]?.boardColor===preferredBoard) {
      const used = lobby.members.map((m,i)=>m.boardColor ?? defaultBoardColorForSeat(i));
      lobby = await roomStore.setLobbyCustomization(activeRoomCode,lobby.members[1].uid,
        {boardColor:firstAvailableBoardColor(1,used)});
    }
    if (lobby.members.some((member, seat) =>
      (member.boardColor ?? defaultBoardColorForSeat(seat)) === preferredBoard)) return lobby;
    return roomStore.setLobbyCustomization(activeRoomCode, lobby.hostUid, { boardColor: preferredBoard });
  }, [activeRoomCode, preferredBoard, soloPlay, game?.campaign?.crown?.arena]);

  const handleRematch = useCallback(async () => {
    if (!activeRoomCode || !room || !soloPlay) return;
    await runWithBusy(async () => {
      const replay = stageById(room.game?.campaign?.id);
      if (replay && !available(soloProgress.stages, replay)) return handleReturnToCampaignMenu();
      const lobbyRoom = await reopenTable();
      const preferences: SoloPreferences = replay
        ? { ...soloPreferences, route: "campaign", campaignId: replay.id }
        : { ...soloPreferences, route: soloSession?.route === "challenge" ? "challenge" : "free" };
      setSoloPreferences(preferences);
      await configureAndStartSoloMatch(activeRoomCode, preferences, lobbyRoom);
    });
  }, [activeRoomCode, configureAndStartSoloMatch, handleReturnToCampaignMenu, reopenTable, room, runWithBusy, soloPlay, soloPreferences, soloProgress.stages, soloSession]);

  const handleReturnToLobby = useCallback(async () => {
    if (!activeRoomCode) {
      return;
    }
    if (campaignPlay) {
      await handleReturnToCampaignMenu();
      return;
    }
    await runWithBusy(async () => {
      receiveRoom(await reopenTable());
    });
  }, [activeRoomCode, campaignPlay, handleReturnToCampaignMenu, reopenTable, runWithBusy]);

  useEffect(() => {
    if (!room || game || busy || !campaignPlay) {
      return;
    }
    void handleReturnToCampaignMenu();
  }, [busy, campaignPlay, game, handleReturnToCampaignMenu, room]);

  const handleSetGameMode = useCallback(async (gameMode: GameMode) => {
    if (!activeRoomCode) {
      return;
    }
    await runWithBusy(async () => {
      const nextRoom = await roomStore.setGameMode(activeRoomCode, gameMode);
      receiveRoom(nextRoom);
    });
  }, [activeRoomCode, runWithBusy]);

  const handleSetLobbySettings = useCallback(async (update: LobbySettingsUpdate) => {
    if (!activeRoomCode) {
      return;
    }
    await runWithBusy(async () => {
      const nextRoom = await roomStore.setLobbySettings(activeRoomCode, update);
      receiveRoom(nextRoom);
    });
  }, [activeRoomCode, runWithBusy]);

  const pauseStage = useCallback(() => {
    if (!activeStage || !activeRoomCode || !soloSession || soloSession.finalized
      || soloSession.seed !== game?.initialSeed || game.phase === "finished") return false;
    return saveSoloSession(activeRoomCode, { ...soloSession, ownedAtPause: wonPrizes(soloProgress) });
  }, [activeStage, activeRoomCode, game?.initialSeed, game?.phase, soloSession, soloProgress]);

  useEffect(() => {
    if (!activeStage || !soloPlay) return;
    window.addEventListener("pagehide", pauseStage);
    return () => window.removeEventListener("pagehide", pauseStage);
  }, [activeStage, pauseStage, soloPlay]);

  const handleLeaveRoom = useCallback(async () => {
    if (rushRoom) return closeRush();
    const roomCodeToLeave = activeRoomCode;
    const parking = soloPlay && roomCodeToLeave && activeStage && game?.phase !== "finished"
      && available(soloProgress.stages, activeStage);
    if (parking) {
      const bookmark = { code: roomCodeToLeave, stage: activeStage };
      try {
        roomStore.flushRoom?.(roomCodeToLeave);
        if (!pauseStage() || !saveSoloProgress(soloProgress) || !saveStageBookmark(bookmark)) {
          setError("Couldn’t save the stage. Free up browser storage and try again.");
          return;
        }
      } catch {
        setError("Couldn’t save the table. Your game is still open.");
        return;
      }
      setSavedStage(bookmark);
      setResumeCode(roomCodeToLeave);
    }
    roomCodeRef.current = "";
    setRoom(null);
    setActiveRoomCode("");
    setRoomCodeField("");
    setLandingDestination("home");
    setSoloPlay(true);
    window.history.replaceState(
      { ...(window.history.state ?? {}), kspLandingDestination: "home" },
      "",
      window.location.href,
    );
    if (parking) return;
    window.localStorage.removeItem(soloPlay ? LAST_SOLO_GAME_KEY : LAST_ROOM_KEY);

    if (roomCodeToLeave) {
      if (soloPlay) saveSoloSession(roomCodeToLeave, null);
      await roomStore.leaveRoom(roomCodeToLeave).catch(() => undefined);
    }
    if (!soloPlay) {
      void roomStore.initialize().then(setUid).catch(() => undefined);
    }
  }, [activeRoomCode, activeStage, game?.phase, pauseStage, soloPlay, soloProgress, rushRoom, closeRush]);

  const handleCopyCode = useCallback(async () => {
    if (!activeRoomCode || !navigator.clipboard) {
      return;
    }
    await runRoomTask(async () => {
      const text = canHostOnline ? activeRoomCode : window.location.href;
      await navigator.clipboard.writeText(text);
      setCopied(true);
    });
  }, [activeRoomCode, canHostOnline, runRoomTask]);

  const handleCopyBrowserLink = useCallback(async (reconnect = false) => {
    if (!activeRoomCode || !navigator.clipboard || !roomStore.prepareOnline) {
      return;
    }
    setTunnelBusy(true);
    setError(null);
    try {
      let inviteOrigin = reconnect ? null : onlineOrigin;
      if (!inviteOrigin) {
        inviteOrigin = await roomStore.prepareOnline(reconnect);
        setOnlineOrigin(inviteOrigin);
      }
      const inviteUrl = new URL(inviteOrigin);
      inviteUrl.searchParams.set("room", activeRoomCode);
      const roomKey = room?.inviteKey || inviteKeyField;
      if (roomKey) {
        inviteUrl.searchParams.set("key", roomKey);
      }
      inviteUrl.searchParams.set("backend", "self-hosted");
      inviteUrl.searchParams.set("play", "multiplayer");
      await navigator.clipboard.writeText(inviteUrl.toString());
      setLinkCopied(true);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Could not prepare the browser invite link.");
    } finally {
      setTunnelBusy(false);
    }
  }, [activeRoomCode, inviteKeyField, onlineOrigin, room?.inviteKey]);

  const handleToggleRoomLock = useCallback(async (locked: boolean) => {
    if (!activeRoomCode || !roomStore.setRoomLocked) {
      return;
    }
    await runWithBusy(async () => {
      receiveRoom(await roomStore.setRoomLocked!(activeRoomCode, locked));
    });
  }, [activeRoomCode, runWithBusy]);

  const handleKickMember = useCallback(async (playerUid: string) => {
    if (!activeRoomCode || !roomStore.kickMember) {
      return;
    }
    await runWithBusy(async () => {
      receiveRoom(await roomStore.kickMember!(activeRoomCode, playerUid));
    });
  }, [activeRoomCode, runWithBusy]);

  const handleSetAiPlayerCount = useCallback(
    async (count: number) => {
      const setAiPlayerCount = roomStore.setAiPlayerCount;
      if (!activeRoomCode || !setAiPlayerCount) {
        return;
      }
      await runWithBusy(async () => {
        receiveRoom(await setAiPlayerCount(activeRoomCode, count));
      });
    },
    [activeRoomCode, runWithBusy],
  );

  const handleSetAiDifficulty = useCallback(
    async (playerUid: string, difficulty: AiDifficulty) => {
      const setAiDifficulty = roomStore.setAiDifficulty;
      if (!activeRoomCode || !setAiDifficulty) {
        return;
      }
      optimisticAiDifficulties.current.set(playerUid, difficulty);
      setRoom((currentRoom) => applyOptimisticAiDifficulties(currentRoom, optimisticAiDifficulties.current));
      setError(null);
      try {
        aiDifficultyMutationSequence.current = (aiDifficultyMutationSequence.current + 1) % 1000;
        const clientMutationId = Date.now() * 1000 + aiDifficultyMutationSequence.current;
        const nextRoom = await setAiDifficulty(activeRoomCode, playerUid, difficulty, clientMutationId);
        if (optimisticAiDifficulties.current.get(playerUid) === difficulty) {
          optimisticAiDifficulties.current.delete(playerUid);
        }
        receiveRoom(nextRoom);
      } catch (nextError) {
        if (optimisticAiDifficulties.current.get(playerUid) === difficulty) {
          optimisticAiDifficulties.current.delete(playerUid);
        }
        setError(nextError instanceof Error ? nextError.message : "Something went sideways.");
      }
    },
    [activeRoomCode],
  );

  const handleSetLobbyCustomization = useCallback(
    async (
      playerUid: string,
      customization: { boardColor?: BoardColor; character?: CharacterTokenId },
    ) => {
      if (!activeRoomCode) {
        return;
      }
      if (customization.character && !canWear(soloProgress, "character", customization.character)) return;
      if (customization.boardColor && !canWear(soloProgress, "board", customization.boardColor)) return;
      await runWithBusy(async () => {
        const nextRoom = await roomStore.setLobbyCustomization(activeRoomCode, playerUid, customization);
        if (playerUid === uid && customization.boardColor) wardrobe.remember({ board: customization.boardColor });
        receiveRoom(nextRoom);
      });
    },
    [activeRoomCode, runWithBusy, uid, wardrobe, soloProgress],
  );

  const handleProfileAvatarChange = useCallback((avatar: ProfileAvatar) => {
    if (avatar.kind === "preset" && !canWear(soloProgress, "character", avatar.id)) return false;
    const persisted = storeProfileAvatar(avatar);
    setProfileAvatar(avatar);
    if (!activeRoomCode || !uid) {
      return persisted;
    }
    void roomStore
      .setPlayerProfile(activeRoomCode, liveProfileForAvatar(avatar))
      .then((nextRoom) => receiveRoom(nextRoom))
      .catch((nextError: unknown) => {
        setError(nextError instanceof Error ? nextError.message : "Something went sideways.");
      });
    return persisted;
  }, [activeRoomCode, uid, soloProgress]);

  const handleProfileFlameChange = useCallback((flame: ProfileFlame | null) => {
    setProfileFlame(flame);
  }, []);

  useEffect(() => {
    const roomFlame = me?.profileFlame ?? (me?.soulMelterExFlames ? "mythic" : null);
    if (!activeRoomCode || !me || roomFlame === profileFlame) {
      return;
    }
    void roomStore
      .setPlayerProfile(activeRoomCode, { profileFlame })
      .then((nextRoom) => receiveRoom(nextRoom))
      .catch((nextError: unknown) => {
        setError(nextError instanceof Error ? nextError.message : "Something went sideways.");
      });
  }, [activeRoomCode, me, profileFlame]);

  useEffect(() => {
    if (!activeRoomCode || !me) {
      return;
    }
    const nextName = displayName.trim().slice(0, 32) || "Player";
    if (me.displayName === nextName) {
      return;
    }
    const timeout = window.setTimeout(() => {
      void roomStore
        .setPlayerProfile(activeRoomCode, { displayName: nextName })
        .then((nextRoom) => receiveRoom(nextRoom))
        .catch((nextError: unknown) => {
          setError(nextError instanceof Error ? nextError.message : "Something went sideways.");
        });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [activeRoomCode, displayName, me]);

  const sendAction = useCallback(
    async (action: GameAction) => {
      if (!activeRoomCode && !rushRoom) {
        return;
      }
      if (!rushRoom && room && uid && (action.type === "selectToken" || action.type === "arrangeRecipes")) {
        if (action.type === "selectToken") {
          const current = selectedRoomIngredient(room);
          action = { ...action, toggle: false, tokenId: action.toggle !== false && current?.source === action.source && current.token.id === action.tokenId ? null : action.tokenId };
        }
        const pending = { action, actorUid: uid, code: activeRoomCode, turnStartedAt: game?.turnStartedAt ?? 0 };
        pendingVisual.current = pending;
        setRoom(current => withPendingVisual(current));
        try {
          const next = await roomStore.submitAction(activeRoomCode, action);
          if (activeRoomCode !== roomCodeRef.current) return;
          authoritativeRoom.current = newerRoom(authoritativeRoom.current, next);
          if (pendingVisual.current === pending) pendingVisual.current = null;
          setRoom(withPendingVisual(authoritativeRoom.current));
        } catch (error) {
          if (pendingVisual.current === pending) pendingVisual.current = null;
          if (activeRoomCode !== roomCodeRef.current) return;
          setRoom(withPendingVisual(authoritativeRoom.current));
          setError(error instanceof Error ? error.message : "The room connection needs another attempt.");
        }
        return;
      }
      if (["placeSelected", "returnSelected", "storeSelected", "keepSelectedInStorage"].includes(action.type) && !selectedToken) {
        setError("Choose an ingredient first.");
        return;
      }
      action = explicitGameAction(action, selectedToken);
      if (rushRoom) return actInRush(action);
      const submit = async () => {
        const next = await roomStore.submitAction(activeRoomCode, action);
        if (activeRoomCode !== roomCodeRef.current) return;
        authoritativeRoom.current = newerRoom(authoritativeRoom.current, next);
        setRoom(withPendingVisual(authoritativeRoom.current));
        if (soloPlay && game && myPlayer && next.version > (room?.version ?? -1)) {
          const preGame = game;
          const actorUid = myPlayer.uid;
          const roomCodeForSave = activeRoomCode;
          const cachedOptions = learningOptions.length ? learningOptions : undefined;
          // React may defer the updater. Schedule the worker from this
          // submitted position, independently of when React renders it.
          const session = reviewSession.current;
          const review = !cachedOptions && session && needsDecisionAnalysis(session, preGame, action, actorUid, next.lastAction)
            ? session : null;
          setSoloSession(current => {
            if (!current) return current;
            const updated = captureSoloAction(current, preGame, action, actorUid, next.lastAction, cachedOptions);
            if (updated !== current) saveSoloSession(roomCodeForSave, updated);
            return updated;
          });
          if (review) {
            void analyzeLearningOptionsAsync(preGame).then((options) => {
              if (!options.length || roomCodeRef.current !== roomCodeForSave) return;
              setSoloSession(current => {
                if (!current || roomCodeRef.current !== roomCodeForSave) return current;
                const updated = applySoloDecision(current, preGame, action, actorUid, options, review);
                if (updated !== current) saveSoloSession(roomCodeForSave, updated);
                return updated;
              });
            });
          }
        }
      };
      if (soloPlay) {
        setError(null);
        try { await submit(); }
        catch (error) { setError(error instanceof Error ? error.message : "Something went sideways."); }
      } else await runWithBusy(submit);
    },
    [activeRoomCode, game, myPlayer, room, uid, selectedToken, runWithBusy, soloPlay, learningOptions, rushRoom, actInRush],
  );

  const handleCheatAction = useCallback(
    async (action: GameAction, undo: PendingCheatUndo | null = null) => {
      await sendAction(action);
      setPendingCheatUndo(undo);
    },
    [sendAction],
  );

  const handleUndoCheat = useCallback(async () => {
    if (!game || !pendingCheatUndo || !canApplyCheatUndo(game, pendingCheatUndo.action)) {
      setPendingCheatUndo(null);
      return;
    }
    await sendAction(pendingCheatUndo.action);
    setPendingCheatUndo(null);
  }, [game, pendingCheatUndo, sendAction]);

  useEffect(() => {
    if (pendingCheatUndo && (!game || !canApplyCheatUndo(game, pendingCheatUndo.action))) {
      setPendingCheatUndo(null);
    }
  }, [game, pendingCheatUndo]);

  useEffect(() => {
    if (soloPlay && game && isHost) {
      return;
    }
    setCheatMode(false);
    setPendingCheatUndo(null);
  }, [game?.rngSeed, isHost, soloPlay]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!cheatMode || busy || event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey)) {
        return;
      }
      event.preventDefault();
      void handleUndoCheat();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, cheatMode, handleUndoCheat]);

  useEffect(() => {
    if ((!activeRoomCode && !rushRoom) || !game || (!soloPlay && !isHost) || busy || enteringVoid || enteringCrown) {
      return;
    }

    const autoplayPlayer = getAiTurnPlayer(game);
    if (!autoplayPlayer) {
      return;
    }

    let cancelled = false;
    let timeout = 0;
    void chooseAiActionAsync(game).then((action) => {
      if (!action || cancelled) {
        return;
      }
      if (action.type === "autoChooseOpeningCards") {
        void sendAction(action);
        return;
      }
      const pace = soloPlay ? aiDelayForPace(soloPreferences.pace) : 120;
      // Keep a little time for the bosses' moves to land. Instant is
      // still instant, including on a two-rival turn.
      const encounter = game.campaign?.crown;
      const delay = !pace ? 0 : encounter && game.drawActionsTaken===0 && game.currentPlayerIndex!==2
        ? (pace < 300 ? 620 : 900) : (inVoid || encounter) ? (pace < 300 ? 285 : 470) : pace;
      timeout = window.setTimeout(() => {
        if (!cancelled) void sendAction(action);
      }, delay);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [activeRoomCode, busy, enteringVoid, enteringCrown, game, inVoid, isHost, sendAction, soloPlay, soloPreferences.pace, rushRoom]);

  const handleResetRoomView = useCallback(() => {
    if (rushRoom) return closeRush();
    setRoom(null);
    setActiveRoomCode("");
    setRoomCodeField("");
    setLandingDestination("home");
    setError(soloPlay ? "Game view refreshed." : "Room view refreshed.");
  }, [soloPlay, rushRoom, closeRush]);
  const handleOpenManual = useCallback(() => setManualOpen(true), []);
  const handleMuralRevealed = useCallback((achievementIds: string[]) => {
    const revealed = new Set(achievementIds);
    setPendingMuralRevealIds((ids) => ids.filter((id) => !revealed.has(id)));
  }, []);
  const handlePaceChange = useCallback((pace: SoloPreferences["pace"]) => {
    setSoloPreferences((preferences) => ({ ...preferences, pace }));
  }, []);
  const handleSaveStages = useCallback((edits: StageEdits) => {
    const updated = { ...soloProgress, stages: editStageClears(soloProgress.stages, edits) };
    const saved = saveSoloProgress(updated);
    setSoloProgress(updated);
    return saved;
  }, [soloProgress]);
  const renderSaveEditor = useCallback<RenderSaveEditor>((dismissSettings) => {
    function saveAchievements(updated: SoloProgress, resetAll = false) {
      const { fresh } = announceAchievements(updated, resetAll ? "reset" : "edit");
      const saved = saveSoloProgress(updated);
      setSoloProgress(updated);
      // Leave the full tray visible when the pieces are about to fly into place.
      if (saved && fresh.length && !room && landingDestination === "achievements") dismissSettings();
      return saved;
    }
    return <SaveEditor busy={busy} stages={soloProgress.stages} unlockedAchievementIds={soloProgress.unlockedAchievementIds}
      onSaveStages={handleSaveStages}
      onSaveAchievements={edits => saveAchievements(editSoloAchievements(soloProgress, edits, achievementProgress), edits.resetAll)}
      onSetHundredPercentSave={() => saveAchievements(createHundredPercentSoloProgress(soloProgress))} />;
  }, [busy, soloProgress, achievementProgress, handleSaveStages, announceAchievements, room, landingDestination]);
  const handleDebugCrash = useCallback((debugError: Error) => {
    setDebugOpen(false);
    setError(`Debug tools closed safely. ${debugError.message || "The diagnostics panel could not open."}`);
  }, []);

  const navigateLandingDestination = useCallback((destination: LandingDestination) => {
    if (destination === landingDestination) {
      return;
    }
    setLandingDestination(destination);
    if (destination === "home") {
      window.history.replaceState(
        { ...(window.history.state ?? {}), kspLandingDestination: "home" },
        "",
        window.location.href,
      );
      return;
    }
    window.history.pushState(
      { ...(window.history.state ?? {}), kspLandingDestination: destination },
      "",
      window.location.href,
    );
  }, [landingDestination]);

  // Visiting the mantel is a camera detour. Keep the room subscription,
  // table components and landing destination in place behind it.
  const openJukebox = useCallback(() => {
    if (bossMusicLocked || jukeboxVisit) return;
    window.history.pushState({ ...window.history.state, kspJukebox: true }, "", window.location.href);
    setJukeboxVisit("open");
  }, [bossMusicLocked, jukeboxVisit]);
  const closeJukebox = useCallback(() => {
    if (window.history.state?.kspJukebox) window.history.back();
    else setJukeboxVisit("returning");
  }, []);
  useEffect(() => {
    if (bossMusicLocked && jukeboxVisit === "open") closeJukebox();
  }, [bossMusicLocked, jukeboxVisit, closeJukebox]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (jukeboxVisit === "open" || event.state?.kspJukebox) {
        const book = document.querySelector<HTMLDialogElement>("dialog.songbook[open]");
        if (book && !bossMusicLocked && !event.state?.kspJukebox) {
          book.dispatchEvent(new Event("cancel", { cancelable: true }));
          window.history.pushState({ ...event.state, kspJukebox: true }, "", window.location.href);
          return;
        }
        setJukeboxVisit(event.state?.kspJukebox && !bossMusicLocked ? "open" : "returning");
        return;
      }
      const sheet = document.querySelector<HTMLDialogElement>("dialog.campaign-sheet[open], dialog.rush-screen[open]");
      if (sheet) {
        sheet.dispatchEvent(new Event("cancel", { cancelable: true }));
        window.history.pushState({ ...window.history.state, kspLandingDestination: landingDestination }, "", window.location.href);
        return;
      }
      setManualOpen(false);
      setDebugOpen(false);
      if (debugOpen || manualOpen) return;
      if (room) {
        if (!busy) {
          void handleLeaveRoom();
        }
        return;
      }
      const destination = event.state?.kspLandingDestination;
      setLandingDestination(
        ["menu", "campaign", "achievements", "party"].includes(destination)
          ? destination
          : "home",
      );
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [busy, handleLeaveRoom, room, manualOpen, debugOpen, landingDestination, jukeboxVisit, bossMusicLocked]);

  // Stay in the selected stage until both sweets have been chosen. The table
  // camera needs the actual board to be mounted when it measures the deal.
  const view: View = currentStage && isDraftTurn ? "campaign" : game ? "game" : room ? "seats" : landingDestination;
  const storyWorld = view === "game" && campaignPlay && !game?.campaign?.rush && !voidField && !crownField
    ? activeStage?.world : undefined;
  const tableReady = arrived === view || inVoid || !!crown || (!!storyWorld && !jukeboxVisit);
  const cameraView = atJukebox ? "jukebox" : view;
  useLayoutEffect(() => {
    if (jukeboxVisit !== "returning" || arrived !== view) return;
    setJukeboxVisit(null);
    if (!bossMusicLocked) document.querySelector<HTMLButtonElement>(".pick-mantel, .jukebox-shortcut")?.focus({ preventScroll:true });
  }, [jukeboxVisit, arrived, view, bossMusicLocked]);
  useEffect(() => {
    if (view !== "achievements") requestGoal(null);
  }, [view]);
  const handleCloseManual = useCallback(() => setManualOpen(false), []);
  useEffect(() => {
    if (room || view === "home" || manualOpen || debugOpen) return;
    const back = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented &&
          !document.querySelector(".settings-window,[aria-modal=true],dialog[open]")) {
        navigateLandingDestination(view === "campaign" ? "menu" : "home");
      }
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, [room, view, manualOpen, debugOpen, navigateLandingDestination]);
  const handleResumeContinue = useCallback(() => {
    if (continueCode) void continueSolo(continueCode);
  }, [continueCode, continueSolo]);
  const freePlayLobby = room && !game && !campaignPlay && soloPlay && !selectedSoloContent(soloPreferences);
  const onMap = view === "campaign" && !room;
  const tools = (
    <TopBar onMap={onMap}
      christmas={christmas}
      onJukebox={view === "home" || bossMusicLocked ? undefined : openJukebox}
      onToggleChristmas={view === "home" ? toggleChristmas : undefined}
      onBack={room && !game && !campaignPlay && hotseat ? handleLeaveRoom
        : view === "party" && !room && canHostOnline ? () => navigateLandingDestination("home") : undefined}
      activeRoomCode={activeRoomCode}
      busy={busy}
      canHostOnline={canHostOnline}
      canUseCheats={canHostOnline && (room ? room.settings.mode === "solo" || isHost : !activeRoomCode)}
      cheatMode={cheatMode}
      copied={copied}
      game={soloPlay && isHost ? game : null}
      ingredientInteractionMode={ingredientInteractionMode}
      learningAllowed={learningAllowed}
      learningMode={learningMode}
      pace={soloPreferences.pace}
      pendingCheatUndo={pendingCheatUndo}
      storeKind={roomStore.kind}
      soloPlay={soloPlay}
      theme={theme}
      debugOpen={debugOpen}
      sfxMuted={sfx.muted}
      sfxVolume={sfx.volume}
      onCopyCode={handleCopyCode}
      onCheatAction={handleCheatAction}
      onCheatModeChange={setCheatMode}
      onDebugChange={setDebugOpen}
      onIngredientInteractionModeChange={setIngredientInteractionMode}
      onLearningModeChange={setLearningMode}
      onOpenManual={handleOpenManual}
      onPaceChange={handlePaceChange}
      onSfxMutedChange={sfx.setMuted}
      onSfxVolumeChange={sfx.setVolume}
      onThemeChange={setTheme}
      renderSaveEditor={renderSaveEditor}
      onUndoCheat={handleUndoCheat}
    />
  );
  return (
    <Wardrobe.Provider value={wardrobe}>
    <MusicSettingsProvider voidCombat={arena === "void" && !enteringVoid && game?.phase === "making"}>
    <div className="cottage-app" data-map={onMap || undefined} data-view={view} data-jukebox={bossMusicLocked ? undefined : jukeboxVisit ?? undefined}
      data-free-play={soloPlay && !campaignPlay || undefined}
      data-ready={(view === "campaign" && !jukeboxVisit) || tableReady}
      data-rush={game?.campaign?.rush ? game.campaign.rush.clears.length + 1 : undefined}
      data-story-table={storyWorld ?? (game?.phase === "party" ? arena : undefined)}
      data-crown={crown?.fight.arena} data-crown-phase={crown ? impact?.phase ?? game?.phase : undefined}
      data-crown-entry={enteringCrown || undefined}
      data-void={inVoid ? impact?.phase ?? game?.phase : undefined}
      data-void-entry={enteringVoid || undefined}>
      <Cottage view={cameraView} ready={arrived === cameraView} onArrive={setArrived}
        arena={arena} musicLocked={bossMusicLocked} openJukebox={openJukebox} closeJukebox={closeJukebox}
        navigate={navigateLandingDestination} name={displayName} onName={setDisplayName}
        resume={continueCode && !activeRoomCode && !rush.view ? handleResumeContinue : undefined}
        goalRequest={goalRequest} progress={soloProgress} pending={pendingMuralRevealIds} reveal={handleMuralRevealed}
        christmas={christmas}
        night={theme === "night"} onThemeChange={setTheme} />
      {voidField && game && <Suspense fallback={null}>
        <VoidLayer part="scene" game={game} key={game.initialSeed} fighting={view === "game"} enter={enteringVoid ? finishEntrance : undefined} />
      </Suspense>}
      {crownField && game && <Suspense fallback={null}>
        <CrownLayer key={game.initialSeed} part="field" battle={crownField} enter={enteringCrown ? finishEntrance : undefined} />
      </Suspense>}
      <div className={`c1u ${debugOpen ? "is-debug-layout" : ""}`} inert={atJukebox || !!impact || enteringCrown || (view === "game" && !tableReady)}>
      {storyWorld && <StoryLandscape world={storyWorld} paused={atJukebox} />}
      {!onMap && tools}

      {!soloPlay && activeRoomCode && connectionStatus === "reconnecting" ? (
        <div className="c17" role="status">
          <strong>Reconnecting</strong>
          <span>Restoring your live connection to the table...</span>
        </div>
      ) : null}

      {error ? (
        <div className="c17" role="status">
          <strong>Heads up</strong>
          <span>{error}</span>
        </div>
      ) : null}

      {!room ? (
        <LandingView
          visit={{
            tools, reveal: mapReveal, albumVisit, onLocated: () => setAlbumVisit(undefined), onSeen: () => setMapReveal(undefined),
            paused: manualOpen || debugOpen || atJukebox || !!rush.view,
            night: theme === "night", setNight: night => setTheme(night ? "night" : "day"),
          }}
          onRush={rushUnlocked ? () => { setSoloPlay(true); rush.open(); } : undefined}
          savedStage={savedStage?.stage}
          onResume={() => { if (savedStage) continueSolo(savedStage.code); }}
          activeRoomCode={activeRoomCode}
          busy={busy || status === "booting"}
          canHostOnline={canHostOnline}
          displayName={displayName}
          previewLoading={previewLoading}
          roomCodeField={roomCodeField}
          roomPreview={roomPreview}
          status={status}
          destination={landingDestination}
          soloPreferences={soloPreferences}
          soloProgress={soloProgress}
          onCreateRoom={handleCreateRoom}
          onDisplayNameChange={setDisplayName}
          onJoinRoom={handleJoinRoom}
          onRoomCodeChange={(value) => {
            const trimmed = value.trim();
            setRoomCodeField(/^https?:\/\//i.test(trimmed) ? value : normalizeRoomCode(value));
          }}
          onDestinationChange={navigateLandingDestination}
          onSoloPreferencesChange={setSoloPreferences}
        />
      ) : freePlayLobby ? (
        <RoomErrorBoundary roomCode={room.code} solo setup="Free Play" onReset={handleLeaveRoom}>
          <TableSeats
            key={room.code}
            room={room}
            busy={busy || !isHost}
            chefName={displayName}
            onChefNameChange={setDisplayName}
            progress={soloProgress}
            avatar={profileAvatar}
            flame={profileFlame}
            onAvatarChange={handleProfileAvatarChange}
            onFlameChange={handleProfileFlameChange}
            onUpdate={(update, live) => (live ? runRoomTask : runWithBusy)(async () => receiveRoom(await update(roomStore)))}
            onStart={handleStartGame}
            renderDifficulty={(difficulty, playerName, onChange, mixed, onPreview) => (
              <AiDifficultySelector shared mixed={mixed} onPreview={onPreview} busy={busy || !isHost} difficulty={difficulty}
                playerName={playerName} onChange={onChange} />
            )}
          />
        </RoomErrorBoundary>
      ) : rushRoom && game?.phase === "finished" && !impact ? null : !game && campaignPlay ? null : !game ? (
        <LobbyView
          busy={busy}
          canHotseat={hotseat}
          canShareBrowserLink={Boolean(isHost && canHostOnline && roomStore.prepareOnline)}
          codeCopied={copied}
          isHost={isHost}
          linkCopied={linkCopied}
          me={me}
          profileAvatar={profileAvatar}
          profileFlame={profileFlame}
          room={room}
          tunnelBusy={tunnelBusy}
          tunnelStatus={tunnelStatus}
          onCopyBrowserLink={handleCopyBrowserLink}
          onCopyCode={handleCopyCode}
          onKickMember={roomStore.kickMember ? handleKickMember : undefined}
          onLeaveRoom={handleLeaveRoom}
          onProfileAvatarChange={handleProfileAvatarChange}
          onProfileFlameChange={handleProfileFlameChange}
          onSetAiDifficulty={handleSetAiDifficulty}
          onSetAiPlayerCount={handleSetAiPlayerCount}
          onSetGameMode={handleSetGameMode}
          onSetLobbySettings={handleSetLobbySettings}
          onSetLobbyCustomization={handleSetLobbyCustomization}
          onToggleRoomLock={roomStore.setRoomLocked ? handleToggleRoomLock : undefined}
          soloPreferences={soloPreferences}
          soloProgress={soloProgress}
          onSoloPreferencesChange={soloPreferences => setSoloPreferences(soloPreferences)}
          onStartGame={handleStartGame}
        />
      ) : (
        <RoomErrorBoundary roomCode={room.code} solo={soloPlay} fight={!!(voidField || crownField)} onReset={handleResetRoomView}>
          <GameRoom
            key={room.code}
            album={soloPlay && !rushRoom && !game.campaign?.rush ? soloProgress : undefined}
            busy={busy || !!impact}
            campaign={campaignPlay}
            currentStage={currentStage}
            cheatMode={cheatMode}
            game={impact ?? game}
            finalHit={finalHit}
            ingredientInteractionMode={ingredientInteractionMode}
            isDraftTurn={isDraftTurn}
            isHost={isHost}
            isMyTurn={isMyTurn}
            learningAvailable={learningAvailable}
            learningMode={activeLearningMode}
            analyzing={analysis?.game !== game}
            learningOptions={arrived === view || inVoid || crown ? learningOptions : []}
            placementStep={placementStep}
            profileAvatar={profileAvatar}
            room={room}
            perspectivePlayerUid={myPlayer?.uid ?? null}
            selectedToken={selectedToken}
            soloReport={soloReport}
            onAction={sendAction}
            onCheatAction={handleCheatAction}
            onLearningModeChange={setLearningMode}
            onLeaveRoom={handleLeaveRoom}
            onRematch={handleRematch}
            onReturnToLobby={handleReturnToLobby}
          />
        </RoomErrorBoundary>
      )}

      {rush.view && (!rush.view.active || (game?.phase === "finished" && !impact)) && (
        <Suspense fallback={<div className="campaign-loading" role="status">Opening Boss Rush…</div>}>
          <BossRush slot={rush.view.slot} stages={soloProgress.stages} result={rush.view.active} invalid={rush.view.invalid}
            notice={rush.view.notice} onContinue={rush.resume} onClose={closeRush} onPractice={rush.practice} finalHit={finalHit}
            onStart={() => rush.start({ ...initialProfileForAvatar(profileAvatar, profileFlame, profilePin, preferredBoard), displayName })} />
        </Suspense>
      )}
      {manualOpen ? (
        <Suspense fallback={<ManualModalFallback onClose={handleCloseManual} />}>
          <ManualModal open onClose={handleCloseManual} />
        </Suspense>
      ) : null}
      {debugOpen ? (
        <DebugErrorBoundary onCrash={handleDebugCrash}>
          <Suspense fallback={null}>
            <DebugOverlay
              appStatus={status}
              backend={roomStore.kind}
              busy={busy}
              enabled
              game={game}
              lastError={error}
              room={room}
              uid={uid}
              onClose={() => setDebugOpen(false)}
            />
          </Suspense>
        </DebugErrorBoundary>
      ) : null}
      {landingDestination === "achievements" && !room && arrived === "achievements" && <CaseButton className="puzzle-case" />}
      {wardrobe.selected && <Suspense fallback={null}><Collection
        onFind={activeRoomCode || room ? undefined : ({ source }, campaignId) => {
          if (campaignId) {
            setMapReveal(undefined);
            setAlbumVisit(campaignId);
            setSoloPreferences(current => ({ ...current, route: "campaign", campaignId }));
            navigateLandingDestination("campaign");
          } else {
            requestGoal(source.kind === "achievement" ? { id: source.id } : null);
            navigateLandingDestination("achievements");
          }
        }}
        progress={soloProgress} avatar={profileAvatar} busy={busy} room={room} uid={uid}
        onAvatar={handleProfileAvatarChange}
        onBoard={async board => {
          if (activeRoomCode && uid && room && !game) {
            const ok = await runWithBusy(async () => receiveRoom(await roomStore.setLobbyCustomization(activeRoomCode, uid, { boardColor: board })));
            if (!ok) return false;
          }
          wardrobe.remember({ board });
          return true;
        }}
        onPin={async pin => {
          if (activeRoomCode) {
            const ok = await runWithBusy(async () => receiveRoom(await roomStore.setPlayerProfile(activeRoomCode, { profilePin: pin })));
            if (!ok) return false;
          }
          wardrobe.remember({ pin });
          return true;
        }}
      /></Suspense>}
      {visibleNotice && (
        <AchievementToast
          key={visibleNotice.key}
          count={visibleNotice.goals.length}
          reward={visibleNotice.reward}
          achievement={visibleNotice.goals[0]}
          pieceIndex={soloProgress.achievementPuzzleSlots[visibleNotice.goals[0]?.id] ?? 0}
        />
      )}
      </div>
    </div>
    </MusicSettingsProvider>
    </Wardrobe.Provider>
  );
}

const TopBar = memo(function TopBar(props: {
  onMap: boolean;
  christmas: boolean;
  onJukebox?: () => void;
  onToggleChristmas?: () => void;
  onBack?: () => void;
  activeRoomCode: string;
  busy: boolean;
  canHostOnline: boolean;
  canUseCheats: boolean;
  cheatMode: boolean;
  copied: boolean;
  game: GameSnapshot | null;
  ingredientInteractionMode: IngredientInteractionMode;
  learningAllowed: boolean;
  learningMode: boolean;
  pace: SoloPreferences["pace"];
  pendingCheatUndo: PendingCheatUndo | null;
  soloPlay: boolean;
  storeKind: "local" | "self-hosted";
  theme: AppTheme;
  debugOpen: boolean;
  sfxMuted: boolean;
  sfxVolume: number;
  onCopyCode: () => Promise<void>;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
  onCheatModeChange: (enabled: boolean) => void;
  onDebugChange: (open: boolean) => void;
  onIngredientInteractionModeChange: (mode: IngredientInteractionMode) => void;
  onLearningModeChange: (enabled: boolean) => void;
  onOpenManual: () => void;
  onPaceChange: (pace: SoloPreferences["pace"]) => void;
  renderSaveEditor: RenderSaveEditor;
  onSfxMutedChange: (muted: boolean) => void;
  onSfxVolumeChange: (volume: number) => void;
  onThemeChange: (theme: AppTheme) => void;
  onUndoCheat: () => Promise<void>;
}) {
  return (
    <header className={props.onMap ? "map-utilities" : "c21"}>
      <div className="c12">
        <img className="cafe-brand-logo" src="/cafe/kirby-cafe-logo.webp" alt="Kirby Café" />
        <div>
          <h1>Sweets Party</h1>
        </div>
      </div>

      {props.onBack && (
        <button className="room-ticket lobby-back" type="button" aria-disabled={props.busy} onClick={props.busy ? undefined : props.onBack}>
          Back
        </button>
      )}
      <div className="co">
        {props.onJukebox && (
          <button className="c8 jukebox-shortcut" type="button" aria-label="Open jukebox" title="Jukebox"
            aria-haspopup="dialog" onClick={props.onJukebox}><MusicNote /></button>
        )}
        {!props.soloPlay && props.activeRoomCode ? (
          <button className="c7" type="button" onClick={() => void props.onCopyCode()}>
            <span>Room</span>
            <strong>{props.activeRoomCode}</strong>
            <em>{props.copied ? (props.canHostOnline ? "Code copied" : "Link copied") : (props.canHostOnline ? "Copy code" : "Copy link")}</em>
          </button>
        ) : null}
        {props.onToggleChristmas && (
          <button className="c8 christmas-toggle" type="button" aria-label="Christmas"
            aria-pressed={props.christmas} title={props.christmas ? "Turn off Christmas" : "Turn on Christmas"}
            onClick={props.onToggleChristmas}>
            <Charm name="tree" /><span>Christmas</span>
          </button>
        )}
        <button className="c8 cottage-theme" type="button" aria-label={props.theme === "day" ? "Switch to night" : "Switch to day"}
          title={props.theme === "day" ? "Night mode" : "Day mode"}
          onClick={() => props.onThemeChange(props.theme === "day" ? "night" : "day")}>
          <Charm name={props.theme === "day" ? "moon" : "sun"} />
        </button>
        <button className="c8 rule-book" aria-label="Rules" title="Rules" data-sfx="modal-open" type="button" onClick={props.onOpenManual}>
          <Charm name="book" />
        </button>
        <SettingsMenu
          busy={props.busy}
          canUseCheats={props.canUseCheats}
          cheatMode={props.cheatMode}
          debugOpen={props.debugOpen}
          game={props.game}
          ingredientInteractionMode={props.ingredientInteractionMode}
          learningAllowed={props.learningAllowed}
          learningMode={props.learningMode}
          pace={props.pace}
          pendingCheatUndo={props.pendingCheatUndo}
          sfxMuted={props.sfxMuted}
          sfxVolume={props.sfxVolume}
          soloPlay={props.soloPlay}
          onCheatAction={props.onCheatAction}
          onCheatModeChange={props.onCheatModeChange}
          onDebugChange={props.onDebugChange}
          onIngredientInteractionModeChange={props.onIngredientInteractionModeChange}
          onLearningModeChange={props.onLearningModeChange}
          onPaceChange={props.onPaceChange}
          renderSaveEditor={props.renderSaveEditor}
          onSfxMutedChange={props.onSfxMutedChange}
          onSfxVolumeChange={props.onSfxVolumeChange}
          onUndoCheat={props.onUndoCheat}
        />
      </div>
    </header>
  );
});

const SettingsMenu = memo(function SettingsMenu(props: {
  busy: boolean;
  canUseCheats: boolean;
  cheatMode: boolean;
  debugOpen: boolean;
  game: GameSnapshot | null;
  ingredientInteractionMode: IngredientInteractionMode;
  learningAllowed: boolean;
  learningMode: boolean;
  pace: SoloPreferences["pace"];
  pendingCheatUndo: PendingCheatUndo | null;
  sfxMuted: boolean;
  sfxVolume: number;
  soloPlay: boolean;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
  onCheatModeChange: (enabled: boolean) => void;
  onDebugChange: (open: boolean) => void;
  onIngredientInteractionModeChange: (mode: IngredientInteractionMode) => void;
  onLearningModeChange: (enabled: boolean) => void;
  onPaceChange: (pace: SoloPreferences["pace"]) => void;
  renderSaveEditor: RenderSaveEditor;
  onSfxMutedChange: (muted: boolean) => void;
  onSfxVolumeChange: (volume: number) => void;
  onUndoCheat: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"game" | "trainer" | "save">("game");
  const hasTrainer = !!(props.canUseCheats && props.soloPlay && props.game);
  const closeMenu = useCallback(() => {
    setTab("game");
    setOpen(false);
  }, []);
  // A recipe may be dragged between the trainer and the live table.
  const menuRef = useOutsideDismiss(open, closeMenu, tab === "trainer");
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = () => {
    closeMenu();
    trigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!props.canUseCheats || (tab === "trainer" && !hasTrainer)) setTab("game");
  }, [props.canUseCheats, hasTrainer, tab]);

  return (
    <div className="c1v" ref={menuRef}>
      <button ref={trigger} aria-expanded={open} aria-label="Settings" title="Settings"
        className="c8 c1o" type="button" onClick={() => open ? closeMenu() : setOpen(true)}>
        <Charm name="gear" />
      </button>
      {open && (
        <div className="c13 settings-window starry" role="region" aria-label="Settings" data-page={tab}>
          <div className="starry-sky">
            <strong><Charm name="gear" />Settings</strong>
            <button type="button" className="starry-close" aria-label="Close settings" onClick={dismiss}>×</button>
          </div>
          {props.canUseCheats && <div className="starry-tabs" role="group" aria-label="Settings pages">
            <button type="button" aria-pressed={tab === "game"} onClick={() => setTab("game")}>Game</button>
            {hasTrainer && <button type="button" aria-pressed={tab === "trainer"} onClick={() => setTab("trainer")}>Trainer</button>}
            <button type="button" aria-pressed={tab === "save"} onClick={() => setTab("save")}>Save data</button>
          </div>}
          <div className="starry-body" key={tab}>
            {tab === "game" && <>
              <div className="starry-row">
                <div className="starry-title"><Pin id="rainbow" />Ingredient controls</div>
                <div className="starry-pair" role="group" aria-label="Ingredient controls">
                  {(["drag", "place"] as const).map(mode => (
                    <button type="button" key={mode} aria-pressed={props.ingredientInteractionMode === mode}
                      onClick={() => props.onIngredientInteractionModeChange(mode)}>
                      Click and {mode}
                    </button>
                  ))}
                </div>
                <p>{props.ingredientInteractionMode === "drag"
                  ? "Click collects to storage. Hold and drag to place."
                  : "Click an ingredient, then click its destination."}</p>
              </div>
              {props.soloPlay && <div className="starry-row">
                <div className="starry-title"><Pin id="comet" />AI speed</div>
                <div className="starry-pair" role="group" aria-label="AI speed">
                  {SOLO_PACE_OPTIONS.map(option => (
                    <button type="button" key={option.id} aria-pressed={props.pace === option.id}
                      title={option.description} onClick={() => props.onPaceChange(option.id)}>
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>}
              {props.soloPlay && props.learningAllowed && <div className="starry-row">
                <button className="starry-line starry-switch" type="button" aria-pressed={props.learningMode}
                  onClick={() => props.onLearningModeChange(!props.learningMode)}>
                  <span className="starry-title"><CafeCoach />Café Coach <kbd aria-hidden="true">L</kbd></span>
                  <span className="starry-toggle">{props.learningMode ? "On" : "Off"}</span>
                </button>
              </div>}
              <SoundSettingsControls muted={props.sfxMuted} volume={props.sfxVolume}
                toggleMuted={() => props.onSfxMutedChange(!props.sfxMuted)}
                setVolume={props.onSfxVolumeChange} />
              <button aria-pressed={props.debugOpen} className="starry-debug" type="button"
                onClick={() => props.onDebugChange(!props.debugOpen)}>Debug {props.debugOpen ? "On" : "Off"}</button>
            </>}
            {tab === "save" && props.canUseCheats && props.renderSaveEditor(dismiss)}
            {tab === "trainer" && hasTrainer && props.game && <MatchCheats
              busy={props.busy}
              cheatMode={props.cheatMode}
              game={props.game}
              pendingCheatUndo={props.pendingCheatUndo}
              onCheatAction={props.onCheatAction}
              onCheatModeChange={props.onCheatModeChange}
              onUndoCheat={props.onUndoCheat}
            />}
          </div>
        </div>
      )}
    </div>
  );
});

function LandingView(props: {
  visit: MapVisit;
  onRush?: () => void;
  savedStage?: Stage;
  onResume: () => void;
  activeRoomCode: string;
  busy: boolean;
  canHostOnline: boolean;
  destination: LandingDestination;
  displayName: string;
  previewLoading: boolean;
  roomCodeField: string;
  roomPreview: RoomPreviewInfo | null;
  status: AppStatus;
  soloPreferences: SoloPreferences;
  soloProgress: SoloProgress;
  onCreateRoom: (playMode?: "solo" | "multiplayer", preferences?: SoloPreferences) => Promise<void>;
  onDestinationChange: (destination: LandingDestination) => void;
  onDisplayNameChange: (value: string) => void;
  onJoinRoom: () => Promise<void>;
  onRoomCodeChange: (value: string) => void;
  onSoloPreferencesChange: (preferences: SoloPreferences) => void;
}) {
  const startSolo = (route: SoloPreferences["route"]) => {
    const preferences = { ...props.soloPreferences, route };
    props.onSoloPreferencesChange(preferences);
    void props.onCreateRoom("solo", preferences);
  };

  if (props.destination === "campaign") {
    return (
      <RoomErrorBoundary roomCode="campaign" solo setup="Campaign" onReset={() => props.onDestinationChange("menu")}>
        <StageSelect
          visit={props.visit}
          onRush={props.onRush}
          savedStage={props.savedStage}
          onResume={props.onResume}
          busy={props.busy || props.status === "error" || !!props.activeRoomCode}
          selectedId={props.soloPreferences.campaignId}
          onSelect={stage => props.onSoloPreferencesChange({ ...props.soloPreferences, campaignId: stage.id })}
          progress={props.soloProgress}
          onBack={() => props.onDestinationChange("menu")}
          onStart={stage => {
            const preferences = { ...props.soloPreferences, route: "campaign" as const, campaignId: stage.id };
            props.onSoloPreferencesChange(preferences);
            void props.onCreateRoom("solo", preferences);
          }}
        />
      </RoomErrorBoundary>
    );
  }

  if (props.destination === "party") {
    return (
      <PartyRoomMenu
        activeRoomCode={props.activeRoomCode}
        busy={props.busy}
        canHostOnline={props.canHostOnline}
        displayName={props.displayName}
        previewLoading={props.previewLoading}
        roomCodeField={props.roomCodeField}
        roomPreview={props.roomPreview}
        status={props.status}
        onCreateRoom={props.onCreateRoom}
        onDisplayNameChange={props.onDisplayNameChange}
        onJoinRoom={props.onJoinRoom}
        onRoomCodeChange={props.onRoomCodeChange}
      />
    );
  }

  if (props.destination !== "menu") return null;
  return (
    <TableMenu
      busy={props.busy || props.status === "error"}
      onCampaign={() => {
        props.onSoloPreferencesChange({ ...props.soloPreferences, route: "campaign", campaignId: props.savedStage?.id ?? nextStage(props.soloProgress.stages).id });
        props.onDestinationChange("campaign");
      }}
      onMultiplayer={() => props.onDestinationChange("party")}
      onStartFreePlay={() => startSolo("free")}
    />
  );
}

function PartyRoomMenu(props: {
  activeRoomCode: string;
  busy: boolean;
  canHostOnline: boolean;
  displayName: string;
  previewLoading: boolean;
  roomCodeField: string;
  roomPreview: RoomPreviewInfo | null;
  status: AppStatus;
  onCreateRoom: (playMode?: "solo" | "multiplayer") => Promise<void>;
  onDisplayNameChange: (value: string) => void;
  onJoinRoom: () => Promise<void>;
  onRoomCodeChange: (value: string) => void;
}) {
  const [pendingAction, setPendingAction] = useState<"join" | "create" | null>(null);
  const trimmedCode = props.roomCodeField.trim();
  const isPastedLink = /^https?:\/\//i.test(trimmedCode);
  const normalizedCode = isPastedLink ? "" : normalizeRoomCode(trimmedCode);
  const remoteInviteView = !props.canHostOnline;
  const preview = props.roomPreview;
  const previewBlockedReason = preview && !preview.canJoin
    ? preview.status !== "lobby"
      ? "This match already started."
      : preview.locked
        ? "This room is locked by the host."
        : preview.requiresKey && preview.keyValid === false
          ? "Ask the host for the full invite link."
          : "This room is currently full."
    : null;
  const canSubmitJoin = remoteInviteView
    ? Boolean(
        !props.busy &&
        !props.previewLoading &&
        pendingAction === null &&
        props.status !== "error" &&
        normalizedCode.length >= 3 &&
        (!preview || preview.canJoin),
      )
    : Boolean(
        !props.busy &&
        pendingAction === null &&
        props.status !== "error" &&
        (isPastedLink || normalizedCode.length >= 3),
      );

  async function connectRoom(action: "join" | "create") {
    if (props.busy || pendingAction) return;
    setPendingAction(action);
    try {
      if (action === "join") await props.onJoinRoom();
      else await props.onCreateRoom("multiplayer");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <main className="party-room-menu">
      {remoteInviteView && (
        <header>
          {preview && <h2>Join {preview.hostName}'s table</h2>}
          <p>
            {previewBlockedReason
              ? previewBlockedReason
              : preview
                ? `${preview.memberCount} of ${preview.maxPlayers} seats filled in ${preview.gameMode === "classic" ? "Classic" : "Extended"} mode.`
                : props.previewLoading
                  ? "Checking room..."
                  : "Enter your name to take a seat."}
          </p>
        </header>
      )}
      <div className={`party-room-menu__fields ${remoteInviteView ? "is-single-field" : ""}`}>
        <label>
          <span>Your name</span>
          <input
            value={props.displayName}
            maxLength={32}
            placeholder="Player"
            onChange={(event) => props.onDisplayNameChange(event.target.value)}
          />
        </label>
        {!remoteInviteView ? (
          <label>
            <span>Room code or invite link</span>
            <PendingBorder busy={pendingAction !== null}>
              <input
                value={props.roomCodeField}
                maxLength={260}
                placeholder={props.activeRoomCode || "K7M9P"}
                readOnly={pendingAction !== null}
                aria-busy={pendingAction !== null}
                onChange={(event) => props.onRoomCodeChange(event.target.value)}
              />
            </PendingBorder>
          </label>
        ) : null}
      </div>
      <div className="party-room-menu__actions">
        <button
          type="button"
          disabled={!canSubmitJoin}
          aria-busy={pendingAction === "join"}
          onClick={() => void connectRoom("join")}
        >
          {pendingAction === "join"
            ? isPastedLink
              ? "Opening link"
              : "Connecting"
            : isPastedLink
              ? "Open invite link"
              : "Join room"}{" "}
          <span aria-hidden="true">→</span>
        </button>
        {!remoteInviteView ? (
          <button
            type="button"
            disabled={props.busy || pendingAction !== null || props.status === "error" || isPastedLink}
            aria-busy={pendingAction === "create"}
            onClick={() => void connectRoom("create")}
          >
            {pendingAction === "create" ? "Creating room" : "Host online room"} <span aria-hidden="true">✦</span>
          </button>
        ) : null}
      </div>
      {!remoteInviteView ? (
        <ul className="party-room-menu__guide">
          <li><strong>Host</strong> Click Host online room, then share your 5-letter code.</li>
          <li><strong>Join</strong> Enter your friend&apos;s 5-letter code above and click Join room.</li>
          <li><strong>No download</strong> In the lobby, the host can copy a browser link so friends join right from any web browser.</li>
        </ul>
      ) : null}
    </main>
  );
}

function LobbyView(props: {
  busy: boolean;
  canHotseat: boolean;
  canShareBrowserLink: boolean;
  codeCopied: boolean;
  isHost: boolean;
  linkCopied: boolean;
  me: RoomMember | null;
  profileAvatar: ProfileAvatar;
  profileFlame: ProfileFlame | null;
  room: RoomState;
  tunnelBusy: boolean;
  tunnelStatus: OnlineTunnelStatus | null;
  onCopyBrowserLink: (reconnect?: boolean) => Promise<void>;
  onCopyCode: () => Promise<void>;
  onKickMember?: (playerUid: string) => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onProfileAvatarChange: (avatar: ProfileAvatar) => boolean;
  onProfileFlameChange: (flame: ProfileFlame | null) => void;
  onSetAiDifficulty: (playerUid: string, difficulty: AiDifficulty) => Promise<void>;
  onSetAiPlayerCount: (count: number) => Promise<void>;
  onSetGameMode: (gameMode: GameMode) => Promise<void>;
  onSetLobbySettings: (update: LobbySettingsUpdate) => Promise<void>;
  onSetLobbyCustomization: (
    playerUid: string,
    customization: { boardColor?: BoardColor; character?: CharacterTokenId },
  ) => Promise<void>;
  onToggleRoomLock?: (locked: boolean) => Promise<void>;
  soloPreferences: SoloPreferences;
  soloProgress: SoloProgress;
  onSoloPreferencesChange: (preferences: SoloPreferences) => void;
  onStartGame: () => Promise<void>;
}) {
  const [editingMemberUid, setEditingMemberUid] = useState<string | null>(null);
  const editingMember = props.room.members.find((member) => member.uid === editingMemberUid) ?? null;
  const humanCount = props.room.members.filter((member) => member.controller === "human").length;
  const cpus = props.room.members.filter((member) => member.controller === "ai");
  const aiCount = cpus.length;
  const maximumAiCount = maxPlayerCountForMode(props.room.gameMode) - humanCount;
  const minimumAiCount = props.canHotseat ? 1 : 0;
  const maximumExtraRecipeCards = Math.max(0, RECIPE_LIBRARY.length - props.room.members.length * 3);
  const selectedExtraRecipeCards = props.room.settings.extendedExtraRecipeCards === null
    ? "all"
    : String(Math.min(props.room.settings.extendedExtraRecipeCards, maximumExtraRecipeCards));
  const soloContent = props.canHotseat ? selectedSoloContent(props.soloPreferences) : null;
  const curatedSolo = props.canHotseat && Boolean(soloContent);
  const lobbySettingCount = (props.room.settings.mode === "multiplayer" ? 1 : 0)
    + (props.room.gameMode === "extended" ? 2 : 0);

  useEffect(() => {
    if (editingMemberUid && !editingMember) {
      setEditingMemberUid(null);
    }
  }, [editingMember, editingMemberUid]);

  const renderMemberCard = (member: RoomMember, index: number) => {
    const difficulty = member.controller === "ai" ? normalizeAiDifficulty(member.aiDifficulty) : null;
    const character = member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(index);
    const boardColor = member.boardColor ?? defaultBoardColorForSeat(index);
    const canCustomize = member.uid === props.me?.uid || (member.controller === "ai" && props.isHost);
    const boardSwatch = BOARD_COLOR_OPTIONS.find((option) => option.id === boardColor)?.swatch;
    const flameBorder = difficulty === "soul-melter-ex"
      ? "mythic"
      : member.controller === "human"
        ? member.uid === props.me?.uid
          ? props.profileFlame
          : member.profileFlame ?? (member.soulMelterExFlames ? "mythic" : null)
        : null;
    return (
      <article
        className={`cr accent-${PLAYER_ACCENTS[index % PLAYER_ACCENTS.length]} ${difficulty ? `ai-seat-card ai-difficulty-${difficulty}` : "human-seat-card"}`}
        key={member.uid}
      >
        <button
          aria-label={canCustomize ? `Customize ${member.displayName || "player"}` : undefined}
          className={`lobby-seat-identity seat-customize-trigger ${canCustomize ? "can-customize" : ""}`}
          disabled={!canCustomize || props.busy}
          type="button"
          onClick={() => setEditingMemberUid(member.uid)}
        >
          {member.uid === props.me?.uid ? (
            <span
              className={`human-seat-profile ${flameBorder ? "soul-melter-ex-profile-badge" : ""}`}
              data-avatar-kind={props.profileAvatar.kind}
              aria-hidden="true"
            >
              {flameBorder ? <SoulMelterExAvatarFlames flame={flameBorder} /> : null}
              <img src={props.profileAvatar.src} alt="" />
              <WornPin id={member.profilePin} />
            </span>
          ) : (
            <span
              className={`${member.controller === "ai" ? "ai-seat-portrait" : "human-seat-profile"} ${flameBorder ? "soul-melter-ex-profile-badge" : ""}`}
              data-avatar-kind={member.avatarImage ? "custom" : "preset"}
              aria-hidden="true"
            >
              {flameBorder ? <SoulMelterExAvatarFlames flame={flameBorder} /> : null}
              <img src={member.avatarImage ?? characterTokenArt(character)} alt="" />
              <WornPin id={member.profilePin} />
            </span>
          )}
          <span className="seat-customize-copy">
            <strong>{member.displayName || "Player"}</strong>
            {member.controller === "ai" ? (
              !props.canHotseat && <span className="lobby-seat-role">AI</span>
            ) : (
              <span className="lobby-seat-role">
                {member.isHost
                  ? "Host"
                  : member.presence !== "active"
                    ? "Away"
                    : member.connectionState === "reconnecting"
                      ? "Reconnecting"
                      : "Ready"}
              </span>
            )}
            <span className="seat-board-chip">
              <span className="seat-board-swatch" style={{ background: boardSwatch }} />
              {boardColorLabel(boardColor)}
            </span>
          </span>
        </button>
        {!props.canHotseat && props.isHost && member.controller === "human" && !member.isHost && props.onKickMember ? (
          <button
            className="lobby-seat-remove"
            type="button"
            disabled={props.busy}
            onClick={() => void props.onKickMember!(member.uid)}
          >
            Remove
          </button>
        ) : null}
        {difficulty ? (
          <div className="solo-rival-tuning">
            <AiDifficultySelector
              busy={props.busy || !props.isHost || Boolean(soloContent)}
              difficulty={difficulty}
              playerName={member.displayName}
              onChange={(nextDifficulty) => props.onSetAiDifficulty(member.uid, nextDifficulty)}
            />
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <>
      <main className={`c1k ${props.canHotseat ? "solo-match-lobby" : ""}`}>
        <section className={`c1s ci ${props.canHotseat ? "solo-match-lobby__main" : ""}`}>
          <div className="cy">
            <p className="c1a">{soloContent?.kicker ?? (props.canHotseat ? "Free play" : "Online party")}</p>
            <h2>{soloContent?.title ?? (props.canHotseat ? "Set the table" : "Party lobby")}</h2>
            {props.canHotseat ? <p className="solo-match-lobby__description">{soloContent?.description ?? "Choose a table style, invite your rivals, and begin."}</p> : null}
          </div>

          {!props.canHotseat ? (
            <div className="lobby-share-bar">
              <div className="lobby-share-bar__code">
                <strong>{props.room.code}</strong>
                <span>
                  {props.canShareBrowserLink
                    ? "Share this code with friends who have the game, or copy a browser link for anyone else."
                    : "Share this code with friends to join."}
                </span>
              </div>
              <div className="lobby-share-bar__actions">
                <button className="c8" type="button" onClick={() => void props.onCopyCode()}>
                  {props.codeCopied ? "Code copied" : "Copy code"}
                </button>
                {props.canShareBrowserLink ? (
                  <button
                    className="c8"
                    type="button"
                    disabled={props.tunnelBusy}
                    onClick={() => void props.onCopyBrowserLink(props.tunnelStatus?.state === "error")}
                  >
                    {props.tunnelBusy
                      ? props.tunnelStatus?.step || "Preparing browser link"
                      : props.tunnelStatus?.state === "error"
                        ? "Reconnect browser link"
                        : props.linkCopied
                          ? "Browser link copied"
                          : "Copy browser link"}
                  </button>
                ) : null}
                {props.isHost && props.onToggleRoomLock ? (
                  <button
                    className="c8"
                    type="button"
                    disabled={props.busy}
                    aria-pressed={Boolean(props.room.locked)}
                    onClick={() => void props.onToggleRoomLock!(!props.room.locked)}
                  >
                    {props.room.locked ? "Unlock room" : "Lock room"}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {curatedSolo && soloContent ? (
            <section className="solo-service-brief" aria-label="Service details">
              <div><small>Your goal</small><strong>{soloContent.objective.label}</strong></div>
              <div><small>Table</small><strong>{soloContent.gameMode}</strong></div>
              <div><small>Guests</small><strong>{soloContent.totalPlayers - 1} rival{soloContent.totalPlayers === 2 ? "" : "s"}</strong></div>
            </section>
          ) : (
            <section className="lobby-mode-switcher" aria-labelledby="lobby-mode-heading">
              <div>
                <p className="c1a">Table style</p>
                <h3 id="lobby-mode-heading">Pick the size of the feast</h3>
                {!props.canHotseat ? <span>Everyone stays in this lobby when the mode changes.</span> : null}
              </div>
              <div className="game-mode-choices lobby-mode-choices" role="group" aria-label="Game mode for the next match">
                <button
                  className={`game-mode-button is-classic ${props.room.gameMode === "classic" ? "is-selected" : ""}`}
                  type="button"
                  aria-pressed={props.room.gameMode === "classic"}
                  disabled={props.busy || !props.isHost}
                  onClick={() => void props.onSetGameMode("classic")}
                >
                  <strong>Classic</strong><small>Up to 4 players, 3 active sweets, and storage for 3 ingredients</small>
                </button>
                <button
                  className={`game-mode-button is-extended ${props.room.gameMode === "extended" ? "is-selected" : ""}`}
                  type="button"
                  aria-pressed={props.room.gameMode === "extended"}
                  disabled={props.busy || !props.isHost}
                  onClick={() => void props.onSetGameMode("extended")}
                >
                  <strong>Extended</strong><small>Up to 8 players, adjustable storage, and extra sweet cards</small>
                </button>
              </div>
            </section>
          )}

          {!curatedSolo && lobbySettingCount > 0 ? <section
            className={`lobby-match-settings ${lobbySettingCount === 1 ? "is-single-setting" : ""}`}
            aria-label={lobbySettingCount === 1 ? "Match setting" : undefined}
            aria-labelledby={lobbySettingCount > 1 ? "lobby-settings-heading" : undefined}
          >
            {lobbySettingCount > 1 ? (
              <div className="lobby-match-settings__heading">
                <p className="c1a">Match settings</p>
                <h3 id="lobby-settings-heading">Finish the table</h3>
              </div>
            ) : null}
            <div className="lobby-match-settings__fields">
              {props.room.settings.mode === "multiplayer" ? (
                <label className="lobby-setting-field">
                  <span>Turn time</span>
                  <select
                    disabled={props.busy || !props.isHost}
                    value={props.room.settings.turnDurationMs ?? 135_000}
                    onChange={(event) => void props.onSetLobbySettings({ turnDurationMs: Number(event.target.value) })}
                  >
                    {TURN_DURATION_OPTIONS.map((durationMs) => (
                      <option key={durationMs} value={durationMs}>{formatLobbyDuration(durationMs)}</option>
                    ))}
                  </select>
                  <small>Each ingredient turn</small>
                </label>
              ) : null}
              {props.room.gameMode === "extended" ? (
                <label className="lobby-setting-field">
                  <span>Extra sweet cards</span>
                  <select
                    disabled={props.busy || !props.isHost}
                    value={selectedExtraRecipeCards}
                    onChange={(event) => void props.onSetLobbySettings({
                      extendedExtraRecipeCards: event.target.value === "all" ? null : Number(event.target.value),
                    })}
                  >
                    <option value="all">All available</option>
                    {Array.from({ length: maximumExtraRecipeCards + 1 }, (_, count) => (
                      <option key={count} value={count}>{count}</option>
                    ))}
                  </select>
                  <small>Beyond the 3 dealt to each player</small>
                </label>
              ) : null}
              {props.room.gameMode === "extended" ? (
                <label className="lobby-setting-field">
                  <span>Ingredient storage</span>
                  <select
                    disabled={props.busy || !props.isHost}
                    value={props.room.settings.extendedStorageMode}
                    onChange={(event) => void props.onSetLobbySettings({
                      extendedStorageMode: event.target.value as "classic" | "expanded",
                    })}
                  >
                    <option value="classic">Classic capacity</option>
                    <option value="expanded">Expanded capacity</option>
                  </select>
                  <small>{props.room.settings.extendedStorageMode === "classic" ? "3 ingredients per player" : "12 ingredients per player"}</small>
                </label>
              ) : null}
            </div>
          </section> : null}

          <div className={`c1m ${props.canHotseat ? "solo-player-list" : ""}`}>
            {props.canHotseat ? (
              <>
                {props.room.members
                  .filter((member) => member.controller === "human")
                  .map((member) => renderMemberCard(member, props.room.members.indexOf(member)))}
                <div id="cpu-seats" className="solo-ai-seat-grid" data-ai-count={aiCount}>
                  {cpus.map((member) => renderMemberCard(member, props.room.members.indexOf(member)))}
                </div>
              </>
            ) : (
              props.room.members.map((member, index) => renderMemberCard(member, index))
            )}
          </div>

          <div className="c1f">
            <button className="c2" type="button" disabled={props.busy || !props.isHost || props.room.members.length < 2} onClick={() => void props.onStartGame()}>
              {soloContent ? `Start ${soloContent.title}` : "Start Party"}
            </button>
            {!props.canHotseat && (
              <button className="c8" type="button" disabled={props.busy} onClick={() => void props.onLeaveRoom()}>
                Leave Room
              </button>
            )}
          </div>
        </section>

        <aside className={`c1e ci ${props.canHotseat ? "solo-rival-picker" : ""}`}>
            <div className="c23">
              <h2 className="ai-rival-count-heading">
                {props.canHotseat
                  ? "How many cooks in the kitchen?"
                  : `${humanCount} human${humanCount === 1 ? "" : "s"} and AI seats`}
              </h2>
              <div className="ce">
                {soloContent ? <span className="solo-locked-rivals">{soloContent.totalPlayers - 1} curated rivals</span> : null}
                {Array.from(
                  { length: maximumAiCount - minimumAiCount + 1 },
                  (_, index) => index + minimumAiCount,
                ).map((count) => (
                  <button
                    aria-label={`${count} AI ${count === 1 ? "seat" : "seats"}`}
                    key={count}
                    type="button"
                    className={aiCount === count ? "ck" : ""}
                    disabled={props.busy || !props.isHost || Boolean(soloContent)}
                    onClick={() => void props.onSetAiPlayerCount(humanCount + count)}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
          </aside>
      </main>
      {editingMember ? (
        <SeatCustomizerDialog
          busy={props.busy}
          member={editingMember}
          members={props.room.members}
          profileAvatar={editingMember.uid === props.me?.uid ? props.profileAvatar : undefined}
          profileFlame={editingMember.uid === props.me?.uid ? props.profileFlame : null}
          soloProgress={props.soloProgress}
          onClose={() => setEditingMemberUid(null)}
          onSetBoardColor={(boardColor) => props.onSetLobbyCustomization(editingMember.uid, { boardColor })}
          onSetCharacter={async (character) => {
            if (editingMember.uid === props.me?.uid) {
              props.onProfileAvatarChange(profileAvatarFromPreset(character));
              return;
            }
            await props.onSetLobbyCustomization(editingMember.uid, { character });
          }}
          onSetProfileAvatar={editingMember.uid === props.me?.uid ? props.onProfileAvatarChange : undefined}
          onSetProfileFlame={props.onProfileFlameChange}
        />
      ) : null}
    </>
  );
}

function SeatCustomizerDialog(props: {
  busy: boolean;
  member: RoomMember;
  members: RoomMember[];
  profileAvatar?: ProfileAvatar;
  profileFlame: ProfileFlame | null;
  soloProgress: SoloProgress;
  onClose: () => void;
  onSetBoardColor: (boardColor: BoardColor) => Promise<void>;
  onSetCharacter: (character: CharacterTokenId) => Promise<void>;
  onSetProfileAvatar?: (avatar: ProfileAvatar) => boolean;
  onSetProfileFlame: (flame: ProfileFlame | null) => void;
}) {
  const customPictureInputRef = useRef<HTMLInputElement>(null);
  const customPictureErrorId = useId();
  const [customPictureError, setCustomPictureError] = useState("");
  const [lockedHint, setLockedHint] = useState("");
  const [isProcessingCustomPicture, setIsProcessingCustomPicture] = useState(false);
  const memberIndex = props.members.findIndex((member) => member.uid === props.member.uid);
  const currentCharacter = props.member.avatarCharacter ?? props.member.avatarHelper ?? defaultCharacterForSeat(memberIndex);
  const currentBoardColor = props.member.boardColor ?? defaultBoardColorForSeat(memberIndex);
  const previewSrc = props.profileAvatar?.src ?? props.member.avatarImage ?? characterTokenArt(currentCharacter);
  const previewKind = props.profileAvatar?.kind ?? (props.member.avatarImage ? "custom" : "preset");
  const usesCustomPicture = previewKind === "custom";
  const activeFlame = props.profileFlame
    ?? props.member.profileFlame
    ?? (props.member.soulMelterExFlames ? "mythic" : null)
    ?? (props.member.controller === "ai" && normalizeAiDifficulty(props.member.aiDifficulty) === "soul-melter-ex"
      ? "mythic"
      : null);

  const openCustomPicturePicker = () => {
    const input = customPictureInputRef.current;
    if (!input) {
      return;
    }
    input.value = "";
    input.click();
  };

  const handleCustomPictureChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || !props.onSetProfileAvatar) {
      return;
    }

    setCustomPictureError("");
    setIsProcessingCustomPicture(true);
    try {
      const avatar = await createProfileAvatarFromFile(file);
      const persisted = props.onSetProfileAvatar(avatar);
      if (!persisted) {
        setCustomPictureError("Picture updated for this visit. Free browser storage to keep it next time.");
      }
    } catch (uploadError) {
      setCustomPictureError(uploadError instanceof Error ? uploadError.message : "Choose another image and try again.");
    } finally {
      input.value = "";
      setIsProcessingCustomPicture(false);
    }
  };
  const occupiedBoards = new Map<BoardColor, RoomMember>();
  const occupiedAiCharacters = new Map<CharacterTokenId, RoomMember>();
  props.members.forEach((member, index) => {
    if (member.uid !== props.member.uid) {
      occupiedBoards.set(member.boardColor ?? defaultBoardColorForSeat(index), member);
      if (props.member.controller === "ai" && member.controller === "ai") {
        occupiedAiCharacters.set(
          member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(index),
          member,
        );
      }
    }
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog.campaign-sheet[open]")) {
        props.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props.onClose]);

  return createPortal(
    <div
      className="seat-customizer-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          props.onClose();
        }
      }}
    >
      <section
        className="seat-customizer-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Customize ${props.member.displayName}`}
      >
        <header className="seat-customizer-header">
          <span
            className={`seat-customizer-preview ${activeFlame ? "soul-melter-ex-profile-badge" : ""}`}
            data-avatar-kind={previewKind}
          >
            {activeFlame ? <SoulMelterExAvatarFlames flame={activeFlame} /> : null}
            <img src={previewSrc} alt="" />
            <WornPin id={props.member.profilePin} />
          </span>
          <span>
            <small>Party seat</small>
            <h2>{props.member.displayName || "Player"}</h2>
          </span>
          <button className="seat-customizer-close" type="button" onClick={props.onClose} aria-label="Close customization">×</button>
        </header>

        <div className="seat-customizer-section">
          <div className="seat-customizer-section-heading">
            <h3>{props.member.controller === "ai" ? "Character token" : "Profile picture"}</h3>
            <span>{props.member.controller === "ai" ? "One character per AI rival" : "Characters can match"}</span>
          </div>
          <div className="seat-character-grid">
            {props.onSetProfileAvatar ? (
              <>
                <input
                  accept="image/png,image/jpeg,image/webp"
                  aria-describedby={customPictureError ? customPictureErrorId : undefined}
                  className="seat-custom-picture-input"
                  onChange={(event) => void handleCustomPictureChange(event)}
                  ref={customPictureInputRef}
                  tabIndex={-1}
                  type="file"
                />
                <button
                  aria-label={`${usesCustomPicture ? "Replace" : "Choose"} custom profile picture`}
                  aria-pressed={usesCustomPicture}
                  className={`seat-character-option seat-custom-picture-option ${usesCustomPicture ? "is-selected" : ""}`}
                  data-avatar-kind={usesCustomPicture ? "custom" : "upload"}
                  disabled={props.busy || isProcessingCustomPicture}
                  onClick={openCustomPicturePicker}
                  title="Choose a PNG, JPEG, or WebP image up to 8 MB"
                  type="button"
                >
                  {usesCustomPicture ? (
                    <img src={previewSrc} alt="" />
                  ) : (
                    <span aria-hidden="true" className="seat-custom-picture-art">
                      <CustomPictureIcon />
                    </span>
                  )}
                  <span>{isProcessingCustomPicture ? "Processing…" : "Custom picture"}</span>
                </button>
              </>
            ) : usesCustomPicture ? (
              <button
                aria-label="Custom picture, selected"
                aria-pressed="true"
                className="seat-character-option is-selected"
                data-avatar-kind="custom"
                disabled
                type="button"
              >
                <img src={previewSrc} alt="" />
                <span>Custom picture</span>
              </button>
            ) : null}
            {CHARACTER_TOKEN_OPTIONS.map((option) => {
              const selected = !usesCustomPicture && option.id === currentCharacter;
              const unlocked = canWear(props.soloProgress, "character", option.id);
              const occupiedByAi = occupiedAiCharacters.get(option.id);
              return (
                <button
                  aria-label={`${option.label}${occupiedByAi ? `, used by ${occupiedByAi.displayName}` : unlocked ? "" : ", locked. " + lockHint("character", option.id)}`}
                  aria-pressed={selected}
                  className={`seat-character-option ${selected ? "is-selected" : ""} ${unlocked ? "" : "is-locked"} ${occupiedByAi ? "is-unavailable" : ""}`}
                  aria-disabled={!unlocked || props.busy || Boolean(occupiedByAi)}
                  disabled={props.busy || Boolean(occupiedByAi)}
                  key={option.id}
                  title={occupiedByAi ? `${occupiedByAi.displayName} is using this character` : unlocked ? option.label : lockHint("character", option.id)}
                  type="button"
                  onClick={() => {
                    setLockedHint(unlocked ? "" : option.label + " · " + lockHint("character", option.id));
                    if (unlocked) void props.onSetCharacter(option.id);
                  }}
                >
                  <img src={characterTokenArt(option.id)} alt="" />
                  {!unlocked && <i className="campaign-lock" aria-hidden="true" />}
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
          {customPictureError ? (
            <p aria-live="polite" className="seat-custom-picture-message" id={customPictureErrorId} role="alert">
              {customPictureError}
            </p>
          ) : null}
        </div>

        {props.profileAvatar ? (
          <div className="seat-customizer-section">
            <div className="seat-customizer-section-heading">
              <h3>Profile effect</h3>
            </div>
            <div className="seat-flame-options" role="group" aria-label="Profile flame">
              {PROFILE_FLAME_OPTIONS.map((option) => {
                const selected = props.profileFlame === option.id;
                return (
                  <button
                    aria-label={`${option.label}${selected ? ", selected. Choose again to remove" : ""}`}
                    aria-pressed={selected}
                    className={`seat-flame-option ${selected ? "is-selected" : ""}`}
                    disabled={props.busy}
                    key={option.id}
                    type="button"
                    onClick={() => props.onSetProfileFlame(selected ? null : option.id)}
                  >
                    <span className="seat-flame-option-preview" data-avatar-kind={previewKind}>
                      <SoulMelterExAvatarFlames flame={option.id} />
                      <img src={previewSrc} alt="" />
                    </span>
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="seat-customizer-section">
          <div className="seat-customizer-section-heading">
            <h3>Board color</h3>
            <span>One color per seat</span>
          </div>
          <div className="seat-board-grid">
            {BOARD_COLOR_OPTIONS.map((option) => {
              const occupiedBy = occupiedBoards.get(option.id);
              const selected = option.id === currentBoardColor;
              const unlocked = canWear(props.soloProgress, "board", option.id);
              return (
                <button
                  aria-label={`${option.label} board${selected ? ", selected" : ""}${unlocked ? "" : ", locked. " + lockHint("board", option.id)}`}
                  aria-disabled={!unlocked || props.busy || Boolean(occupiedBy)}
                  title={unlocked ? option.label : lockHint("board", option.id)}
                  aria-pressed={selected}
                  className={`seat-board-option ${selected ? "is-selected" : ""} ${unlocked ? "" : "is-locked"}`}
                  disabled={props.busy || Boolean(occupiedBy)}
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setLockedHint(unlocked ? "" : option.label + " board · " + lockHint("board", option.id));
                    if (unlocked) void props.onSetBoardColor(option.id);
                  }}
                >
                  {!unlocked && <i className="campaign-lock" aria-hidden="true" />}
                  <img
                    className="seat-board-option-swatch"
                    src={playerBoardArtForSeat(memberIndex, option.id)}
                    alt=""
                  />
                </button>
              );
            })}
          </div>
        </div>
        {lockedHint && <p className="souvenir-lock-tip" role="status">{lockedHint}</p>}
        {props.profileAvatar && <CaseButton className="seat-case" />}
      </section>
    </div>,
    document.body,
  );
}

function CustomPictureIcon() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 32 32">
      <path d="M5.5 10.5h5l2-3h7l2 3h5v14h-21v-14Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="2" />
      <circle cx="16" cy="17" r="5" stroke="currentColor" strokeWidth="2" />
      <path d="M24 7v6M21 10h6" stroke="currentColor" strokeLinecap="square" strokeWidth="2" />
    </svg>
  );
}

function AiDifficultySelector(props: {
  busy: boolean;
  shared?: boolean;
  mixed?: boolean;
  onPreview?: (level: AiDifficulty | null) => void;
  difficulty: AiDifficulty;
  playerName: string;
  onChange: (difficulty: AiDifficulty) => Promise<void>;
}) {
  const committedIndex = Math.max(0, AI_DIFFICULTY_PROFILES.findIndex((candidate) => candidate.id === props.difficulty));
  const [previewPosition, setPreviewPosition] = useState(committedIndex);
  const selectorRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const dragStartRef = useRef<{
    pointerOffsetPercent: number;
    screenTop: number;
    screenHeight: number;
  } | null>(null);
  const previewPositionRef = useRef(previewPosition);
  const publishedDifficultyRef = useRef(props.difficulty);
  const levelIndex = draggingRef.current ? Math.round(previewPosition) : committedIndex;
  const profile = AI_DIFFICULTY_PROFILES[levelIndex] ?? aiDifficultyProfile(props.difficulty);
  const dragAnchors = useMemo(() => {
    return AI_DIFFICULTY_PROFILES.map((candidate) => {
      const box = aiSliderBox(candidate.id);
      return box.y + box.height / 2;
    });
  }, []);

  useEffect(() => {
    if (!draggingRef.current) {
      const nextIndex = Math.max(0, AI_DIFFICULTY_PROFILES.findIndex((candidate) => candidate.id === props.difficulty));
      previewPositionRef.current = nextIndex;
      setPreviewPosition(nextIndex);
      publishedDifficultyRef.current = props.difficulty;
    }
  }, [props.difficulty]);

  const publishIndex = useCallback((nextIndex: number, force = false) => {
    const snappedIndex = Math.min(AI_DIFFICULTY_PROFILES.length - 1, Math.max(0, Math.round(nextIndex)));
    const nextDifficulty = AI_DIFFICULTY_PROFILES[snappedIndex]?.id ?? props.difficulty;
    if (force || nextDifficulty !== publishedDifficultyRef.current) {
      publishedDifficultyRef.current = nextDifficulty;
      void props.onChange(nextDifficulty);
    }
  }, [props.difficulty, props.onChange]);

  const previewDrag = useCallback((clientY: number) => {
    const dragStart = dragStartRef.current;
    if (!dragStart) {
      return;
    }
    const pointerPercent = (clientY - dragStart.screenTop) * 100 / dragStart.screenHeight;
    const sliderPosition = pointerPercent - dragStart.pointerOffsetPercent;
    let continuousIndex = 0;
    if (sliderPosition >= dragAnchors[0]) {
      continuousIndex = 0;
    } else if (sliderPosition <= dragAnchors[dragAnchors.length - 1]) {
      continuousIndex = dragAnchors.length - 1;
    } else {
      for (let index = 0; index < dragAnchors.length - 1; index += 1) {
        const lowerAnchor = dragAnchors[index];
        const upperAnchor = dragAnchors[index + 1];
        if (sliderPosition <= lowerAnchor && sliderPosition >= upperAnchor) {
          continuousIndex = index + (lowerAnchor - sliderPosition) / Math.max(0.001, lowerAnchor - upperAnchor);
          break;
        }
      }
    }
    if (Math.round(continuousIndex) !== Math.round(previewPositionRef.current)) {
      props.onPreview?.(AI_DIFFICULTY_PROFILES[Math.round(continuousIndex)].id);
    }
    previewPositionRef.current = continuousIndex;
    setPreviewPosition(continuousIndex);
    // Free play previews the art locally and commits the whole party once on release.
    if (!props.shared) publishIndex(continuousIndex);
  }, [dragAnchors, props.shared, props.onPreview, publishIndex]);

  const commitPreview = useCallback(() => {
    draggingRef.current = false;
    const snappedIndex = Math.round(previewPositionRef.current);
    previewPositionRef.current = snappedIndex;
    setPreviewPosition(snappedIndex);
    props.onPreview?.(null);
    publishIndex(snappedIndex, true);
  }, [props.onPreview, publishIndex]);

  const chooseIndex = useCallback((nextIndex: number) => {
    const clampedIndex = Math.min(AI_DIFFICULTY_PROFILES.length - 1, Math.max(0, nextIndex));
    const nextDifficulty = AI_DIFFICULTY_PROFILES[clampedIndex]?.id ?? props.difficulty;
    previewPositionRef.current = clampedIndex;
    setPreviewPosition(clampedIndex);
    publishedDifficultyRef.current = nextDifficulty;
    void props.onChange(nextDifficulty);
  }, [props.difficulty, props.onChange]);
  return (
    <section className="ai-spice-selector" data-difficulty={profile.id} aria-label={`${props.playerName} AI difficulty`}>
      <div
        className="ai-spice-screen"
        ref={selectorRef}
      >
        <img key={props.shared ? "table" : profile.id} className="ai-spice-panel" src={profile.imageSrc} alt="" draggable="false" />
        <div
          aria-label={`Choose ${props.playerName} difficulty`}
          aria-orientation="vertical"
          aria-valuemax={AI_DIFFICULTY_PROFILES.length}
          aria-valuemin={1}
          aria-valuenow={levelIndex + 1}
          aria-valuetext={`${profile.label}, ${profile.shortLabel}`}
          className="ai-spice-drag-zone"
          style={boxStyle(aiSliderBox(profile.id))}
          onKeyDown={(event) => {
            if (props.busy) {
              return;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              chooseIndex(levelIndex + 1);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              chooseIndex(levelIndex - 1);
            } else if (event.key === "Home") {
              event.preventDefault();
              chooseIndex(0);
            } else if (event.key === "End") {
              event.preventDefault();
              chooseIndex(AI_DIFFICULTY_PROFILES.length - 1);
            }
          }}
        onPointerDown={(event) => {
          if (props.busy) {
            return;
          }
          draggingRef.current = true;
          const bounds = selectorRef.current?.getBoundingClientRect();
          const screenTop = bounds?.top ?? 0;
          const screenHeight = bounds?.height ?? 1;
          const pointerPercent = bounds
            ? (event.clientY - screenTop) * 100 / screenHeight
            : dragAnchors[levelIndex];
          dragStartRef.current = {
            pointerOffsetPercent: pointerPercent - interpolateAnchor(dragAnchors, previewPositionRef.current),
            screenTop,
            screenHeight,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (draggingRef.current) {
            previewDrag(event.clientY);
          }
        }}
        onPointerUp={(event) => {
          if (!draggingRef.current) {
            return;
          }
          previewDrag(event.clientY);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          dragStartRef.current = null;
          commitPreview();
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          dragStartRef.current = null;
          props.onPreview?.(null);
          previewPositionRef.current = committedIndex;
          setPreviewPosition(committedIndex);
        }}
          role="slider"
          tabIndex={props.busy ? -1 : 0}
          title="Drag the spice gauge up or down"
        >
          <span aria-hidden="true">Drag spice</span>
        </div>
      </div>
      <span className="ai-spice-summary">
        {props.mixed && !draggingRef.current ? "Mixed levels · Drag to set all CPUs" : AI_LOBBY_BLURBS[profile.id]}
      </span>
    </section>
  );
}

function interpolateAnchor(anchors: readonly number[], position: number) {
  const lower = Math.max(0, Math.min(anchors.length - 1, Math.floor(position)));
  const upper = Math.max(0, Math.min(anchors.length - 1, Math.ceil(position)));
  const blend = position - lower;
  return anchors[lower] * (1 - blend) + anchors[upper] * blend;
}

function applyOptimisticAiDifficulties(
  room: RoomState | null,
  difficulties: ReadonlyMap<string, AiDifficulty>,
): RoomState | null {
  if (!room || difficulties.size === 0 || room.status !== "lobby") {
    return room;
  }
  let changed = false;
  const members = room.members.map((member) => {
    const difficulty = difficulties.get(member.uid);
    if (!difficulty || member.controller !== "ai" || member.aiDifficulty === difficulty) {
      return member;
    }
    changed = true;
    return { ...member, aiDifficulty: difficulty };
  });
  return changed ? { ...room, members } : room;
}

function GameRoom(input: {
  analyzing: boolean;
  album?: SoloProgress;
  busy: boolean;
  finalHit?: string;
  campaign: boolean;
  currentStage: StageStatus | null;
  cheatMode: boolean;
  game: GameSnapshot;
  ingredientInteractionMode: IngredientInteractionMode;
  isDraftTurn: boolean;
  isHost: boolean;
  isMyTurn: boolean;
  learningAvailable: boolean;
  learningMode: boolean;
  learningOptions: LearningOption[];
  placementStep: boolean;
  profileAvatar: ProfileAvatar;
  perspectivePlayerUid: string | null;
  room: RoomState;
  selectedToken: SelectedTokenView | null;
  soloReport: SoloPostgameReport | null;
  onAction: (action: GameAction) => Promise<void>;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
  onLearningModeChange: (enabled: boolean) => void;
  onLeaveRoom: () => Promise<void>;
  onRematch: () => Promise<void>;
  onReturnToLobby: () => Promise<void>;
}) {
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<GameAction | null>(null);
  const canCheck = input.learningMode && input.isMyTurn && (input.game.phase === "making" || input.game.phase === "party");
  useLayoutEffect(() => {
    setChecking(false);
    setPreview(null);
  }, [canCheck, input.game.initialSeed, input.game.phase, input.game.turnStartedAt]);
  const onAction = useCallback(async (action: GameAction) => {
    if (!checking || !canCheck || action.type === "selectToken" || action.type === "arrangeRecipes") {
      return input.onAction(action);
    }
    setPreview(explicitGameAction(action, input.selectedToken));
  }, [checking, canCheck, input.onAction, input.selectedToken]);
  const props = { ...input, onAction };
  const duel = voidBattle(props.game);
  const crown = crownBattle(props.game);
  // End the party's screen-wide flights before revealing the stage note
  // or rescue scene. The result itself identifies the final guest.
  const stageResult = !!props.currentStage && props.game.phase === "finished";
  const sharedSelection = selectedRoomIngredient(props.room);
  const selectedMarketTokenId = sharedSelection?.source === "market" ? sharedSelection.token.id : null;
  const setSelectedMarketTokenId = (tokenId: string | null) => { void props.onAction({ type: "selectToken", source: "market", tokenId, toggle: false }); };
  const guidedIngredientInteractionMode = props.learningMode ? "place" : props.ingredientInteractionMode;
  const localDraft = props.perspectivePlayerUid
    ? setupDraftForPlayer(props.game, props.perspectivePlayerUid)
    : null;
  const selectedMarketToken =
    props.game.market.find(
      (token): token is IngredientToken => token.kind === "ingredient" && token.id === selectedMarketTokenId,
    ) ?? null;

  const roomPresentation = useMemo(
    () => ({ room: props.room, onAction: props.onAction }),
    [props.room, props.onAction],
  );

  if (props.currentStage && localDraft && !localDraft.confirmed) {
    return (
      <Suspense fallback={<div className="campaign-loading" role="status">Dealing sweets…</div>}>
        <StageDraft stage={props.currentStage.stage} draft={localDraft} busy={props.busy} rush={props.game.campaign?.rush} album={props.album}
          onAction={props.onAction} onSave={props.onLeaveRoom} />
      </Suspense>
    );
  }

  return (
    <RoomPresentationContext.Provider value={roomPresentation}>
    <SharedDropHighlight />
    {canCheck && preview && <CoachMoveCheck room={props.room} action={preview}
      options={props.analyzing ? null : props.learningOptions}
      onBack={() => setPreview(null)}
      onPlay={move => {
        setPreview(null);
        setChecking(false);
        void input.onAction(move);
      }} />}
    <main className="c1n">
      <section className={`c1l phase-${props.game.phase}`}>
        {crown && props.game.phase==="making" && <Suspense fallback={null}>
          <CrownLayer part="battle" battle={crown} game={props.game} busy={props.busy} onAction={props.onAction} />
        </Suspense>}
        {duel && props.game.phase !== "party" && <Suspense fallback={null}>
          <VoidLayer part="health" battle={props.game.phase === "making" && duel.result ? { ...duel, result: null } : duel} attacking={props.game.phase === "making" && !props.isMyTurn} />
        </Suspense>}
        {props.game.phase !== "finished" && (
          <>
            <GameRibbon
              checking={checking}
              onCheckMove={canCheck ? () => setChecking(value => !value) : undefined}
              campaign={props.campaign}
              currentStage={props.currentStage}
              game={props.game}
              isDraftTurn={props.isDraftTurn}
              isHost={props.isHost}
              isMyTurn={props.isMyTurn}
              learningAvailable={props.learningAvailable}
              learningMode={props.learningMode}
              learningOptions={props.learningOptions}
              selectedMarketTokenId={selectedMarketTokenId}
              selectedToken={props.selectedToken}
              busy={props.busy}
              room={props.room}
              onLeaveRoom={props.onLeaveRoom}
              onLearningModeChange={props.onLearningModeChange}
              onAction={props.onAction}
              onReturnToLobby={props.onReturnToLobby}
            />
            {props.finalHit !== undefined ? <div className="cb"><strong>Final hit</strong><span>{props.finalHit}</span></div> : <MiniTurnNotice
              busy={props.busy}
              game={props.game}
              isDraftTurn={props.isDraftTurn}
              isMyTurn={props.isMyTurn}
              placementStep={props.placementStep}
              selectedToken={props.selectedToken}
              timerEnabled={props.room.settings.mode === "multiplayer" && props.room.settings.turnDurationMs !== null}
              turnDurationMs={props.room.settings.turnDurationMs}
              onAction={props.onAction}
            />}
            {props.game.phase !== "party" && <RecentActivity entries={props.game.log} />}
          </>
        )}
        {props.game.phase === "making" && !duel?.result && !crown?.result && <HelperReminder game={props.game} />}
        {!duel && (!crown || crown.party) && <DeckEmptyWarning game={props.game} />}
        <OpeningDraftWaiting game={props.game} perspectivePlayerUid={props.perspectivePlayerUid} />
        {props.game.phase === "finished" && crown && props.currentStage ? (
          <Suspense fallback={null}>
            <CrownLayer part="ending" battle={crown} status={props.currentStage} report={props.soloReport} busy={props.busy}
              onLeaveRoom={props.onLeaveRoom} onRematch={props.onRematch} onReturnToLobby={props.onReturnToLobby} />
          </Suspense>
        ) : props.game.phase === "finished" && duel && props.currentStage ? (
          <Suspense fallback={null}>
            <VoidLayer part="ending" battle={duel} status={props.currentStage} report={props.soloReport} busy={props.busy} finalHit={props.finalHit}
              onLeaveRoom={props.onLeaveRoom} onRematch={props.onRematch} onReturnToLobby={props.onReturnToLobby} />
          </Suspense>
        ) : props.game.phase === "finished" ? (
          <div className="final-game-stage">
            {!stageResult && <div className="final-party-underlay" aria-hidden="true" inert>
              <PartyMode
                busy={props.busy}
                cheatMode={false}
                game={props.game}
                isMyTurn={false}
                perspectivePlayerUid={props.perspectivePlayerUid}
                profileAvatar={props.profileAvatar}
                onAction={props.onAction}
                onCheatAction={props.onCheatAction}
              />
            </div>}
            <FinalResults
              busy={props.busy}
              currentStage={props.currentStage}
              game={props.game}
              perspectivePlayerUid={props.perspectivePlayerUid}
              profileAvatar={props.profileAvatar}
              solo={props.room.settings.mode === "solo"}
              isHost={props.isHost}
              soloReport={props.soloReport}
              onLeaveRoom={props.onLeaveRoom}
              onRematch={props.onRematch}
              onReturnToLobby={props.onReturnToLobby}
            />
          </div>
        ) : props.game.phase === "party" ? (
          <PartyMode
            album={props.album}
            busy={props.busy}
            cheatMode={props.isHost && props.cheatMode}
            game={props.game}
            isMyTurn={props.isMyTurn}
            perspectivePlayerUid={props.perspectivePlayerUid}
            profileAvatar={props.profileAvatar}
            onAction={props.onAction}
            onCheatAction={props.onCheatAction}
          />
        ) : (
          <div className={`cp adaptive-table game-mode-${props.game.gameMode} player-count-${props.game.players.length} ${props.isMyTurn ? "is-local-turn" : "is-opponent-turn"} ${props.selectedToken || selectedMarketToken ? "is-placement-active" : ""}`}>
            <GameTable
              busy={props.busy}
              game={props.game}
              ingredientInteractionMode={guidedIngredientInteractionMode}
              isMyTurn={props.isMyTurn}
              perspectivePlayerUid={props.perspectivePlayerUid}
              profileAvatar={props.profileAvatar}
              selectedToken={props.selectedToken}
              selectedMarketToken={selectedMarketToken}
              onSelectedMarketTokenChange={setSelectedMarketTokenId}
              onAction={props.onAction}
            />
            <RecipeShelf
              busy={props.busy}
              cheatMode={props.isHost && props.cheatMode}
              game={props.game}
              ingredientInteractionMode={guidedIngredientInteractionMode}
              isMyTurn={props.isMyTurn}
              perspectivePlayerUid={props.perspectivePlayerUid}
              profileAvatar={props.profileAvatar}
              selectedToken={props.selectedToken}
              selectedMarketToken={selectedMarketToken}
              onSelectedMarketTokenChange={setSelectedMarketTokenId}
              onAction={props.onAction}
              onCheatAction={props.onCheatAction}
            />
          </div>
        )}
      </section>

      {localDraft && !localDraft.confirmed ? (
        <OpeningDraft
          album={props.album}
          busy={props.busy}
          draft={localDraft}
          isDraftTurn={props.isDraftTurn}
          advice={props.learningMode ? props.learningOptions : []}
          onAction={props.onAction}
        />
      ) : null}
      {!stageResult && !duel?.result && <CardMotionLayer
        movement={props.room.lastAction ? props.room.lastAction.movement : props.game.lastCardMovement}
        service={crown?.fight.arena === "summit" && props.game.phase === "making" && !crown.result ? {
          remaining:props.game.recipeDeck.length,
          raid:crown.party && crown.fight.move?.kind==="raid" && crown.fight.move.castle ? crown.fight.round : undefined,
          outcome:crown.fight.move?.result?.outcome,
          paused:props.busy || !props.isMyTurn,
          onAction:props.onAction,
        } : undefined}
        groveCards={crown?.fight.arena === "grove" && props.game.phase === "making" ? props.game.recipeDeck.length : undefined}
      />}
      {!stageResult && !duel && <RecipeFinishLayer game={props.game} roomCode={props.room.code} />}
    </main>
    </RoomPresentationContext.Provider>
  );
}

function GameRibbon(props: {
  checking: boolean;
  onCheckMove?: () => void;
  currentStage: StageStatus | null;
  busy: boolean;
  campaign: boolean;
  game: GameSnapshot;
  isDraftTurn: boolean;
  isHost: boolean;
  isMyTurn: boolean;
  learningAvailable: boolean;
  learningMode: boolean;
  learningOptions: LearningOption[];
  selectedMarketTokenId: string | null;
  selectedToken: SelectedTokenView | null;
  room: RoomState;
  onLeaveRoom: () => Promise<void>;
  onLearningModeChange: (enabled: boolean) => void;
  onAction: (action: GameAction) => Promise<void>;
  onReturnToLobby: () => Promise<void>;
}) {
  const { play: playSfx } = useGameSfx();
  const ownsTurn = props.game.phase !== "openingDraft" && props.isMyTurn;
  const turnHeadingRef = useRef<HTMLHeadingElement>(null);
  const soundedTurnKeyRef = useRef<string | null>(null);
  const [turnFlight, setTurnFlight] = useState<{ left: number; top: number; label: string } | null>(null);
  const [confirmLobbyReturn, setConfirmLobbyReturn] = useState(false);
  const turnFlightKey = `${props.game.phase}-${props.game.currentPlayerIndex}-${props.game.turnStartedAt}-${props.game.setupDraft?.playerIndex ?? ""}`;

  useEffect(() => {
    if (!ownsTurn || props.game.phase === "finished" || soundedTurnKeyRef.current === turnFlightKey) {
      return;
    }
    soundedTurnKeyRef.current = turnFlightKey;
    if (props.game.phase==="party" || !isVoidDuel(props.game)) playSfx("turn");
  }, [ownsTurn, playSfx, props.game.phase, turnFlightKey]);

  useLayoutEffect(() => {
    if ((props.game.phase!=="party" && (isVoidDuel(props.game) || props.game.campaign?.crown)) || !ownsTurn || props.game.phase === "finished" || !turnHeadingRef.current) {
      setTurnFlight(null);
      return;
    }

    const bounds = turnHeadingRef.current.getBoundingClientRect();
    setTurnFlight({
      left: bounds.left + bounds.width / 2,
      top: bounds.top + bounds.height / 2,
      label: turnHeadline(props.game, props.isMyTurn, props.isDraftTurn),
    });

    const timeout = window.setTimeout(() => setTurnFlight(null), 1450);
    return () => window.clearTimeout(timeout);
  }, [turnFlightKey, ownsTurn, props.game.phase, props.isDraftTurn, props.isMyTurn]);

  return (
    <div className={`cs ${ownsTurn && props.game.phase !== "finished" ? "is-your-turn" : ""}`}>
      <div>
        <p className="c1a">{props.game.campaign?.rush?.practice ? "Unranked practice" : props.room.settings.mode === "solo" ? "Saved locally" : `Room ${props.room.code}`}</p>
        <h2 ref={turnHeadingRef} className={turnFlight ? "is-turn-flight-active" : ""} aria-live="polite">
          {turnHeadline(props.game, props.isMyTurn, props.isDraftTurn)}
        </h2>
        {turnFlight
          ? createPortal(
              <div
                className="your-turn-flight"
                role="presentation"
                style={
                  {
                    "--turn-flight-left": `${turnFlight.left}px`,
                    "--turn-flight-top": `${turnFlight.top}px`,
                  } as CSSProperties
                }
              >
                {turnFlight.label}
              </div>,
              document.body,
            )
          : null}
      </div>
      
      <div className="c19">
        {props.currentStage && <GoalTracker status={props.currentStage} rush={props.game.campaign?.rush}
          showMargin={props.game.phase==="party" && isBossParty(props.game)} />}
        {props.learningAvailable ? (
          <button
            aria-pressed={props.learningMode}
            aria-label={`Café Coach ${props.learningMode ? "On" : "Off"}`}
            aria-keyshortcuts="L"
            className={`learning-mode-toggle ${props.learningMode ? "is-active" : ""}`}
            title="Café Coach · Press L anywhere"
            type="button"
            onClick={() => props.onLearningModeChange(!props.learningMode)}
          >
            <CafeCoach />
            <span className="learning-state">
              <span aria-hidden="true">Off</span>
              <span>{props.learningMode ? "On" : "Off"}</span>
            </span>
          </button>
        ) : null}
        {props.onCheckMove && (
          <button type="button" className="coach-check-toggle" aria-pressed={props.checking}
            title="Preview your next move and compare it with Café Coach before playing"
            onClick={props.onCheckMove}>
            {props.checking ? "Cancel check" : "Check move"}
          </button>
        )}
        {props.learningAvailable && props.learningMode && props.game.phase !== "finished" ? (
          <LearningHighlights
            game={props.game}
            options={props.learningOptions}
            selectedMarketTokenId={props.selectedMarketTokenId}
            selectedToken={props.selectedToken}
          />
        ) : null}
        {props.isHost && !props.game.campaign?.rush ? (
          <button
            className={`c8 return-lobby-control ${confirmLobbyReturn ? "is-confirming" : ""}`}
            type="button"
            disabled={props.busy}
            onBlur={() => setConfirmLobbyReturn(false)}
            onClick={() => {
              if (props.game.phase === "finished" || confirmLobbyReturn) {
                setConfirmLobbyReturn(false);
                void props.onReturnToLobby();
                return;
              }
              setConfirmLobbyReturn(true);
            }}
          >
            {props.campaign
              ? props.game.phase === "finished"
                ? "Stage select"
                : confirmLobbyReturn
                  ? "Abandon stage"
                  : "Stage select"
              : props.game.phase === "finished"
                ? "Return Party to Lobby"
                : confirmLobbyReturn
                  ? "End Match Now"
                  : "Return to Lobby"}
          </button>
        ) : null}
        <button className="c8" type="button" onClick={() => void props.onLeaveRoom()}>
          {props.game.campaign?.rush?.practice ? <><small className="practice-tag">Unranked</small> Exit practice</> : props.campaign && props.game.phase !== "finished" ? "Save & exit"
            : props.room.settings.mode === "solo" ? "Exit game" : "Leave Room"}
        </button>
      </div>
    </div>
  );
}

function CafeCoach() {
  return <span className="cafe-coach" aria-hidden="true" />;
}

function LearningHighlights(props: {
  game: GameSnapshot;
  options: LearningOption[];
  selectedMarketTokenId: string | null;
  selectedToken: SelectedTokenView | null;
}) {
  const bestOption = props.options[0] ?? null;
  useLayoutEffect(() => {
    if (!bestOption || props.game.phase === "openingDraft") return;
    const guidance = learningGuidanceStep(
      props.game,
      bestOption.action,
      props.selectedToken,
      props.selectedMarketTokenId,
    );
    const rings = guidance.targets.map((target, index) => {
      const ring = document.createElement("span");
      ring.className = `learning-target-ring ${index === 0 ? "is-primary" : "is-secondary"}`;
      ring.setAttribute("aria-hidden", "true");
      ring.hidden = true;
      document.body.appendChild(ring);
      return { ring, target };
    });
    const arrow = guidance.arrowFrom && guidance.arrowTo
      ? createLearningStepArrow(bestOption.reasons[0] ?? "This keeps the strongest scoring route open.")
      : null;
    let animationFrame = 0;
    if (arrow) arrow.root.hidden = arrow.reason.hidden = true;
    // Portaled hints must wait for the underlying UI and follow CSS transforms.
    const tracked = [...new Set([...guidance.targets, guidance.arrowFrom, guidance.arrowTo]
      .filter((element): element is HTMLElement => !!element))];
    if (!tracked.length) return;
    let previous = "";
    const position = () => {
      animationFrame = window.requestAnimationFrame(position);
      const rects = tracked.map(element => element.getBoundingClientRect());
      const visible = tracked.every((element, index) =>
        element.isConnected && rects[index].width > 0 && rects[index].height > 0 &&
        !element.closest("[inert]") && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      const geometry = visible
        ? rects.map(r => [r.left, r.top, r.width, r.height].join(",")).join("|")
        : "";
      if (geometry === previous) return;
      previous = geometry;
      for (const [index, { ring, target }] of rings.entries()) {
        ring.hidden = !visible;
        if (!visible) continue;
        const bounds = rects[index];
        const shortSide = Math.min(bounds.width, bounds.height);
        const gap = Math.min(8, Math.max(4, shortSide * 0.08));
        const round = target.matches("[data-learning-token-id], [data-ingredient-drop-target]") &&
          Math.max(bounds.width, bounds.height) < shortSide * 1.15;
        ring.style.borderRadius = round ? "50%" : `${Math.min(22, shortSide * 0.15 + gap)}px`;
        ring.style.width = `${bounds.width + gap * 2}px`;
        ring.style.height = `${bounds.height + gap * 2}px`;
        ring.style.left = `${bounds.left - gap}px`;
        ring.style.top = `${bounds.top - gap}px`;
      }
      if (arrow && guidance.arrowFrom && guidance.arrowTo) {
        if (visible) positionLearningStepArrow(arrow, guidance.arrowFrom, guidance.arrowTo);
        else arrow.root.hidden = arrow.reason.hidden = true;
      }
    };
    animationFrame = window.requestAnimationFrame(position);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      rings.forEach(({ ring }) => ring.remove());
      arrow?.root.remove();
      arrow?.reason.remove();
    };
  }, [bestOption, props.game, props.selectedMarketTokenId, props.selectedToken]);

  return null;
}

const CHEAT_INGREDIENTS: IngredientType[] = ["sugar", "herb", "berry", "fruit", "milk", "egg", "butter", "chocolate", "wild"];
const CHEAT_RECIPE_MIME = "application/x-ksp-cheat-recipe";
const CHEAT_BOARD_RECIPE_MIME = "application/x-ksp-board-recipe";
const CHEAT_MAX_ACTIVE_RECIPES = 2;

// The player picker and trainer require a live table owned by this player.
function MatchCheats(props: {
  busy: boolean;
  cheatMode: boolean;
  game: GameSnapshot;
  pendingCheatUndo: PendingCheatUndo | null;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
  onCheatModeChange: (enabled: boolean) => void;
  onUndoCheat: () => Promise<void>;
}) {
  const [playerUid, setPlayerUid] = useState(() => activePlayer(props.game).uid);
  const [ingredient, setIngredient] = useState<IngredientType>("wild");
  const [ingredientCount, setIngredientCount] = useState(1);
  const [recipeSearch, setRecipeSearch] = useState("");
  const [view, setView] = useState<"main" | "cards" | "board">("main");
  const [page, setPage] = useState(0);
  const pages = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pages.current?.parentElement) pages.current.parentElement.scrollTop = 0;
  }, [view]);
  const drag = useTokenPointerDrag();

  useEffect(() => {
    setPlayerUid(activePlayer(props.game).uid);
  }, [props.game.rngSeed]);

  useEffect(() => {
    if (!props.game.players.some((player) => player.uid === playerUid)) {
      setPlayerUid(activePlayer(props.game).uid);
    }
  }, [playerUid, props.game]);

  const player = props.game.players.find((entry) => entry.uid === playerUid) ?? activePlayer(props.game);
  const recipes = player.activeRecipes;
  const firstRecipe = recipes[0] ?? null;
  const recipeMatches = useMemo(() => {
    const query = recipeSearch.trim().toLowerCase();
    if (!query) {
      return RECIPE_LIBRARY;
    }
    return RECIPE_LIBRARY.filter((recipe) => `${recipe.name} ${recipe.color} ${recipe.points}`.toLowerCase().includes(query));
  }, [recipeSearch]);
  const canTrainSweetCards = props.game.phase === "making";
  const voidDuel = voidBattle(props.game);
  const crownDuel = crownBattle(props.game);
  const canAddRecipeToSelected = canTrainSweetCards && player.activeRecipes.length < CHEAT_MAX_ACTIVE_RECIPES;

  const addRecipeToPlayer = (targetPlayer: PlayerState, recipeId: string, recipeName: string, slotIndex?: number) => {
    const instanceId = makeCheatRecipeInstanceId();
    if (slotIndex !== undefined) {
      void props.onCheatAction({
        type: "cheatReplaceRecipe",
        playerUid: targetPlayer.uid,
        recipeId,
        slotIndex,
        instanceId,
      });
      return;
    }
    if (targetPlayer.activeRecipes.length >= CHEAT_MAX_ACTIVE_RECIPES) {
      return;
    }
    void props.onCheatAction(
      { type: "cheatAddRecipe", playerUid: targetPlayer.uid, recipeId, instanceId },
      {
        label: `Undo ${recipeName}`,
        action: { type: "cheatRemoveRecipe", playerUid: targetPlayer.uid, recipeId: instanceId },
      },
    );
  };

  const addRecipeToSelectedPlayer = (recipeId: string, recipeName: string) => {
    if (canAddRecipeToSelected) {
      addRecipeToPlayer(player, recipeId, recipeName);
    }
  };

  const removeDraggedRecipe = (dataTransfer: DataTransfer) => {
    const dragged = readBoardRecipeDrag(dataTransfer);
    if (!dragged) {
      return;
    }

    const sourcePlayer = props.game.players.find((entry) => entry.uid === dragged.playerUid);
    const recipe = sourcePlayer?.activeRecipes.find((entry) => entry.instanceId === dragged.recipeId);
    if (!sourcePlayer || !recipe) {
      return;
    }

    const canUndo = recipe.slots.every((slot) => !slot.filled);
    void props.onCheatAction(
      { type: "cheatRemoveRecipe", playerUid: sourcePlayer.uid, recipeId: recipe.instanceId },
      canUndo
        ? {
            label: `Undo remove ${recipe.name}`,
            action: {
              type: "cheatRestoreRecipe",
              playerUid: sourcePlayer.uid,
              recipe: cloneRecipe(recipe),
              slotIndex: dragged.slotIndex,
            },
          }
        : null,
    );
  };

  const pageCount = Math.ceil(recipeMatches.length / 6);
  const cards = view === "main" ? RECIPE_LIBRARY.slice(0, 4) : recipeMatches.slice(page * 6, page * 6 + 6);
  return (
    <div className="starry-trainer" data-view={view} ref={pages}>
      {view !== "main" && <div className="starry-line">
        <button className="starry-link" type="button" onClick={() => setView("main")}>‹ Trainer</button>
        <strong>{view === "cards" ? "Sweet cards · " + recipeMatches.length : "Board tools"}</strong>
      </div>}
      {view === "main" && <>
        <button type="button" className="starry-line starry-switch" aria-pressed={props.cheatMode}
          onClick={() => props.onCheatModeChange(!props.cheatMode)}>
          <span className="starry-title"><Pin id="comet" />Trainer mode</span>
          <span className="starry-toggle">{props.cheatMode ? "On" : "Off"}</span>
        </button>
        <label className="cheat-field starry-player">
          <span>Player</span>
          <select value={player.uid} onChange={(event) => setPlayerUid(event.target.value)}>
            {props.game.players.map((entry) => (
              <option key={entry.uid} value={entry.uid}>
                {entry.displayName}
              </option>
            ))}
          </select>
        </label>

        <div className="cheat-row">
          <label className="cheat-field">
            <span>Ingredient</span>
            <span className="starry-ingredient"><img src={ingredientArt(ingredient)} alt="" />
            <select value={ingredient} onChange={(event) => setIngredient(event.target.value as IngredientType)}>
              {CHEAT_INGREDIENTS.map((entry) => (
                <option key={entry} value={entry}>
                  {INGREDIENTS[entry].label}
                </option>
              ))}
            </select></span>
          </label>
          <div className="cheat-field">
            <span>Count</span>
            <div className="starry-step">
              <button type="button" disabled={ingredientCount <= 1} aria-label="Decrease count" onClick={() => setIngredientCount(ingredientCount - 1)}>−</button>
              <input aria-label="Count" min={1} max={12} type="number" value={ingredientCount}
                onChange={event => setIngredientCount(Math.min(12, Math.max(1, Math.round(Number(event.target.value)))))} />
              <button type="button" disabled={ingredientCount >= 12} aria-label="Increase count" onClick={() => setIngredientCount(ingredientCount + 1)}>+</button>
            </div>
          </div>
        </div>
        <div className="cheat-grid starry-give">
          <button
            type="button"
            disabled={props.busy}
            onClick={() =>
              void props.onCheatAction({
                type: "cheatAddIngredient",
                playerUid: player.uid,
                ingredient,
                count: Math.max(1, Math.min(12, Math.floor(ingredientCount || 1))),
              })
            }
          >
            Give to {player.displayName}
          </button>
          <button type="button" disabled={props.busy || !canTrainSweetCards || !firstRecipe} onClick={() => void props.onCheatAction({ type: "cheatCompleteRecipe", playerUid: player.uid, recipeId: firstRecipe?.instanceId ?? "" })}>
            Complete Sweet
          </button>
        </div>

      </>}
      {view !== "board" && <section className="cheat-catalog" aria-label="Sweet cards">
        {view === "main" ? <div className="starry-line">
          <strong>Sweet cards <small>{RECIPE_LIBRARY.length}</small></strong>
          <button type="button" className="starry-link" onClick={() => setView("cards")}>Browse ›</button>
        </div> : <input type="search" placeholder="Find a sweet" aria-label="Find a sweet" value={recipeSearch}
            onChange={event => { setRecipeSearch(event.target.value); setPage(0); }} />}
        {!cards.length && <p>No sweets found.</p>}
        <div className="cheat-recipe-grid">
          {cards.map((recipe) => (
            <button
              className={`cheat-recipe-card recipe-${recipe.color}`}
              draggable={false}
              title={recipe.name}
              aria-label={recipe.name + ", " + recipe.points + (recipe.points === 1 ? " point" : " points")}
              key={recipe.id}
              type="button"
              disabled={props.busy || !canTrainSweetCards}
              onClick={() => {
                if (drag.suppressClick.current) {
                  return;
                }
                addRecipeToSelectedPlayer(recipe.id, recipe.name);
              }}
              onDragStart={(event) => {
                event.dataTransfer.setData(CHEAT_RECIPE_MIME, recipe.id);
                event.dataTransfer.effectAllowed = "copy";
              }}
              onPointerDown={(event) => {
                drag.startDrag(event, {
                  enabled: canTrainSweetCards && props.cheatMode && !props.busy,
                  immediate: true,
                  art: recipeArt(recipe),
                  tokenId: recipe.id,
                  onDrop: (element, suppressNextClick) => {
                    const target = readRecipeBoardDropTarget(element);
                    const targetPlayer = props.game.players.find((entry) => entry.uid === target?.playerUid);
                    if (!target || !targetPlayer || (target.slotIndex === null && targetPlayer.activeRecipes.length >= CHEAT_MAX_ACTIVE_RECIPES)) {
                      return;
                    }
                    suppressNextClick();
                    addRecipeToPlayer(targetPlayer, recipe.id, recipe.name, target.slotIndex ?? undefined);
                  },
                });
              }}
            >
              <ArtImage src={recipeArt(recipe)} alt="" />
              {view === "cards" && <span>{recipe.name}</span>}
            </button>
          ))}
        </div>
        {view === "cards" && pageCount > 1 && <div className="starry-line">
          <button type="button" aria-label="Previous page" onClick={() => setPage((page + pageCount - 1) % pageCount)}>‹</button>
          <span aria-live="polite">{page + 1} / {pageCount}</span>
          <button type="button" aria-label="Next page" onClick={() => setPage((page + 1) % pageCount)}>›</button>
        </div>}
      </section>}
      {view === "main" && <div className="cheat-grid">
        <button type="button" disabled={props.busy || !props.pendingCheatUndo} onClick={() => void props.onUndoCheat()}>
          {props.pendingCheatUndo ? props.pendingCheatUndo.label : "Undo last move"}
        </button>
        <button type="button" onClick={() => setView("board")}>Board tools ›</button>
      </div>}
      {view === "board" && <>
        <div
          className="cheat-remove-zone"
          onDragOver={(event) => {
            if (props.cheatMode && readBoardRecipeDrag(event.dataTransfer)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            removeDraggedRecipe(event.dataTransfer);
          }}
        >
          <strong>Drop board sweets here</strong>
          <span>Filled sweets are removed as a final trainer move</span>
        </div>

        <div className="cheat-grid cheat-grid-wide">
          <button type="button" disabled={props.busy} onClick={() => void props.onCheatAction({ type: "cheatRefillMarket" })}>
            Refill Board
          </button>
          <button type="button" disabled={props.busy || props.game.phase !== "making"} onClick={() => void props.onCheatAction({ type: "cheatResetTurn" })}>
            Reset Turn
          </button>
          <button type="button" disabled={props.busy || props.game.phase === "finished"} onClick={() => void props.onCheatAction({ type: "cheatAdvanceTurn" })}>
            Advance Turn
          </button>
          {!isBossParty(props.game) && (voidDuel || crownDuel) ? props.game.players.map((rival,seat) => {
            const hp = crownDuel ? (seat ? crownDuel.hp[0] : crownDuel.total-crownDuel.dealt)
              : seat ? voidDuel!.heroHp : voidDuel!.bossHp;
            const retired = crownDuel && seat && !crownDuel.hp[seat];
            if (retired) return null;
            return <button type="button" key={rival.uid} disabled={props.busy || props.game.phase !== "making"}
              onClick={() => void props.onCheatAction({ type:"cheatSetScore", playerUid:rival.uid, score:rival.score+hp })}>
              {seat ? (voidDuel?.formName ?? rival.displayName) + " wins" : "You win"}
            </button>;
          }) : <><button type="button" disabled={props.busy || props.game.phase === "party" || props.game.phase === "finished"} onClick={() => void props.onCheatAction({ type: "cheatStartParty" })}>
            Start Party
          </button>
          <button type="button" disabled={props.busy || props.game.phase === "finished"} onClick={() => void props.onCheatAction({ type: "cheatFinishGame" })}>
            Finish Game
          </button></>}
        </div>
      </>}
      <DragTokenPreview previewRef={drag.previewRef} token={drag.dragToken} />
    </div>
  );
}

function CheatScoreEditor(props: {
  disabled: boolean;
  enabled: boolean;
  score: number;
  onCommit: (score: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => String(props.score));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraft(String(props.score));
    }
  }, [editing, props.score]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    const nextScore = Number.isFinite(parsed) ? Math.max(0, Math.min(999, parsed)) : props.score;
    setEditing(false);
    setDraft(String(nextScore));
    if (nextScore !== props.score) {
      props.onCommit(nextScore);
    }
  };

  if (!props.enabled) {
    return <span className="cheat-score-readout" aria-label={formatCount(props.score, "point")}>{props.score}</span>;
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        aria-label="Set player score"
        className="cheat-score-input"
        disabled={props.disabled}
        inputMode="numeric"
        min={0}
        max={999}
        type="number"
        value={draft}
        onBlur={commit}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          }
          if (event.key === "Escape") {
            setEditing(false);
            setDraft(String(props.score));
          }
        }}
      />
    );
  }

  return (
    <button className="cheat-score-button" type="button" disabled={props.disabled} onClick={() => setEditing(true)}>
      {props.score}
    </button>
  );
}

function canApplyCheatUndo(game: GameSnapshot, action: GameAction): boolean {
  if (game.phase === "finished" && (isVoidDuel(game) || game.campaign?.crown)) return false;
  if (action.type === "cheatSetScore") {
    return Boolean(getPlayerByUid(game, action.playerUid));
  }
  if (action.type === "cheatRemoveRecipe") {
    if (game.phase !== "making") {
      return false;
    }
    const player = getPlayerByUid(game, action.playerUid);
    const recipe = player?.activeRecipes.find((entry) => entry.instanceId === action.recipeId);
    return Boolean(recipe && recipe.slots.every((slot) => !slot.filled));
  }
  if (action.type === "cheatRestoreRecipe") {
    if (game.phase !== "making") {
      return false;
    }
    const player = getPlayerByUid(game, action.playerUid);
    return Boolean(
      player &&
        player.activeRecipes.length < CHEAT_MAX_ACTIVE_RECIPES &&
        action.recipe.slots.every((slot) => !slot.filled) &&
        !game.players.some((entry) => entry.activeRecipes.some((recipe) => recipe.instanceId === action.recipe.instanceId)),
    );
  }
  return false;
}

function makeCheatRecipeInstanceId(): string {
  return `cheat-recipe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readCheatRecipeDrag(dataTransfer: DataTransfer): string | null {
  return dataTransfer.getData(CHEAT_RECIPE_MIME) || null;
}

function readBoardRecipeDrag(dataTransfer: DataTransfer): { playerUid: string; recipeId: string; slotIndex: number } | null {
  const raw = dataTransfer.getData(CHEAT_BOARD_RECIPE_MIME);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as { playerUid?: string; recipeId?: string; slotIndex?: number };
    if (!parsed.playerUid || !parsed.recipeId) {
      return null;
    }
    const slotIndex = typeof parsed.slotIndex === "number" && Number.isFinite(parsed.slotIndex) ? parsed.slotIndex : 0;
    return {
      playerUid: parsed.playerUid,
      recipeId: parsed.recipeId,
      slotIndex,
    };
  } catch {
    return null;
  }
}

function readRecipeBoardDropTarget(element: Element | null): { playerUid: string; slotIndex: number | null } | null {
  const board = element?.closest<HTMLElement>("[data-cheat-player-uid]");
  const playerUid = board?.dataset.cheatPlayerUid;
  if (!playerUid) {
    return null;
  }
  const recipe = element?.closest<HTMLElement>("[data-cheat-recipe-slot-index]");
  const rawSlotIndex = recipe?.dataset.cheatRecipeSlotIndex;
  const slotIndex = rawSlotIndex === undefined ? null : Number(rawSlotIndex);
  return {
    playerUid,
    slotIndex: Number.isFinite(slotIndex) ? slotIndex : null,
  };
}

function cloneRecipe(recipe: RecipeCard): RecipeCard {
  return {
    ...recipe,
    friends: [...recipe.friends],
    requirements: { ...recipe.requirements },
    slots: recipe.slots.map((slot) => ({
      ...slot,
      filled: slot.filled ? { ...slot.filled } : null,
    })),
  };
}

function ClassicIngredient({ game }: { game: GameSnapshot }) {
  const token = game.turnHand[0];
  if (!token) return null;
  // Bandana deals to the current cook's hand even with a full Table.
  // Keep both physical chips by that board, including on an AI turn.
  if (token.type === "wild") return (
    <div className="drop-hand" aria-live="polite">
      {game.turnHand.map(chip => (
        <img key={chip.id} src={ingredientArt(chip.type)} alt="Universal Drop in hand"
          data-drop-id={chip.id} data-learning-token-id={chip.id} data-learning-token-source="hand" />
      ))}
    </div>
  );
  return (
    <div
      className="classic-current-ingredient"
      aria-live="polite"
      data-learning-token-id={token.id}
      data-learning-token-source="hand"
    >
      <img src={ingredientArt(token.type)} alt="" />
      <span>
        <strong>{describeToken(token)}</strong>
        <small>Use it or put it on the Table</small>
      </span>
      {game.turnHand.length > 1 ? <em>{game.turnHand.length} drops waiting</em> : null}
    </div>
  );
}

function MiniTurnNotice(props: {
  busy: boolean;
  game: GameSnapshot;
  isDraftTurn: boolean;
  isMyTurn: boolean;
  placementStep: boolean;
  selectedToken: SelectedTokenView | null;
  timerEnabled: boolean;
  turnDurationMs: number | null;
  onAction: (action: GameAction) => Promise<void>;
}) {
  const c0 = props.selectedToken;

  if (props.game.phase === "finished") {
    return <div className="cb" aria-hidden="true" />;
  }

  return (
    <div className="cb" data-learning-action="pass">
      <strong>{turnActionLabel(props.game)}</strong>
      <span>{turnPrompt(props.game, c0, props.placementStep)}</span>
      {props.game.gameMode === "classic" && props.game.players.length >= 4 && props.game.phase === "making" && props.game.turnHand[0]?.type !== "wild" && (
        <ClassicIngredient game={props.game} />
      )}
      <TurnTimer
        durationMs={props.turnDurationMs}
        enabled={props.timerEnabled}
        game={props.game}
        onAction={props.onAction}
      />
      {c0 ? (
        <button type="button" disabled={props.busy || !props.isMyTurn} onClick={() => void props.onAction({ type: "returnSelected" })}>
          Return
        </button>
      ) : null}
    </div>
  );
}

type LearningGuidanceStep = {
  targets: HTMLElement[];
  arrowFrom: HTMLElement | null;
  arrowTo: HTMLElement | null;
};

type LearningStepArrow = {
  root: HTMLSpanElement;
  reason: HTMLSpanElement;
};

function learningGuidanceStep(
  game: GameSnapshot,
  action: GameAction,
  selectedToken: SelectedTokenView | null,
  selectedMarketTokenId: string | null,
): LearningGuidanceStep {
  const emptyStep = (targets: HTMLElement[]): LearningGuidanceStep => ({ targets, arrowFrom: null, arrowTo: null });

  if (action.type === "placeToken" || action.type === "takeAndPlaceMarketToken") {
    const source = action.type === "takeAndPlaceMarketToken" ? "market" : action.source;
    const sourceTarget = learningTokenTarget(action.tokenId, source);
    const destinationTarget = learningPlacementTarget(game, action);
    const sourceSelected = source === "market"
      ? selectedMarketTokenId === action.tokenId
      : selectedToken?.source === source && selectedToken.token.id === action.tokenId;
    if (sourceSelected && destinationTarget) {
      return {
        targets: [destinationTarget],
        arrowFrom: sourceTarget,
        arrowTo: destinationTarget,
      };
    }
    return emptyStep(sourceTarget ? [sourceTarget] : destinationTarget ? [destinationTarget] : []);
  }

  if (action.type === "takeMarketToken") {
    const sourceTarget = learningTokenTarget(action.tokenId, "market");
    const token = game.market.find((entry) => entry.id === action.tokenId);
    if (token?.kind === "ingredient" && selectedMarketTokenId === action.tokenId) {
      const storageTarget = learningStorageTarget(game);
      if (storageTarget) {
        return { targets: [storageTarget], arrowFrom: sourceTarget, arrowTo: storageTarget };
      }
    }
    return emptyStep(sourceTarget ? [sourceTarget] : []);
  }

  if (action.type === "takeAndStageMarketToken") {
    const sourceTarget = learningTokenTarget(action.tokenId, "market");
    if (selectedMarketTokenId === action.tokenId) {
      const conversionTarget = learningConversionTarget(game);
      if (conversionTarget) {
        return { targets: [conversionTarget], arrowFrom: sourceTarget, arrowTo: conversionTarget };
      }
    }
    return emptyStep(sourceTarget ? [sourceTarget] : []);
  }

  if (action.type === "stageConversionToken" || action.type === "storeHandToken") {
    const source = action.type === "storeHandToken" ? "hand" : selectedToken?.source ?? "reserve";
    const sourceTarget = learningTokenTarget(action.tokenId, source);
    const sourceSelected = selectedToken?.source === source && selectedToken.token.id === action.tokenId;
    const destinationTarget = action.type === "stageConversionToken"
      ? learningConversionTarget(game)
      : learningStorageTarget(game);
    if (sourceSelected && destinationTarget) {
      return { targets: [destinationTarget], arrowFrom: sourceTarget, arrowTo: destinationTarget };
    }
    return emptyStep(sourceTarget ? [sourceTarget] : destinationTarget ? [destinationTarget] : []);
  }

  return emptyStep(learningActionTargets(game, action).slice(0, 1));
}

function learningElements(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-learning-token-id], [data-learning-action], [data-learning-card-id], [data-learning-guest-id], [data-ingredient-drop-target], [data-conversion-player-uid], [data-storage-player-uid]"));
}

function learningTokenTarget(tokenId: string, source: TokenSource | "market"): HTMLElement | null {
  return learningElements().find((element) => element.dataset.learningTokenId === tokenId
    && element.dataset.learningTokenSource === source) ?? null;
}

function learningPlacementTarget(
  game: GameSnapshot,
  action: Extract<GameAction, { type: "placeToken" | "takeAndPlaceMarketToken" }>,
): HTMLElement | null {
  const player = game.players.find((entry) => entry.uid === action.playerUid);
  const recipe = player?.activeRecipes.find((entry) => entry.instanceId === action.recipeId);
  const slotType = recipe?.slots.find((slot) => slot.slotId === action.slotId)?.type;
  return learningElements().find((element) => element.dataset.ingredientDropTarget === "true"
    && element.dataset.playerUid === action.playerUid
    && element.dataset.recipeId === action.recipeId
    && (element.dataset.slotId === action.slotId || (slotType !== undefined && element.dataset.slotType === slotType))) ?? null;
}

function learningStorageTarget(game: GameSnapshot): HTMLElement | null {
  const playerUid = activePlayer(game).uid;
  const storage = learningElements().find((element) => element.dataset.storagePlayerUid === playerUid);
  return storage?.querySelector<HTMLElement>(".storage-place-target")
    ?? learningElements().find((element) => element.dataset.learningAction === "store")?.querySelector<HTMLElement>(".classic-table-slot.is-empty")
    ?? storage
    ?? null;
}

function learningConversionTarget(game: GameSnapshot): HTMLElement | null {
  const conversion = learningElements().find((element) => element.dataset.conversionPlayerUid === activePlayer(game).uid);
  return conversion?.querySelector<HTMLElement>(".conversion-slot.is-empty") ?? conversion ?? null;
}

function createLearningStepArrow(reasonText: string): LearningStepArrow {
  const root = document.createElement("span");
  root.className = "learning-step-arrow";
  root.setAttribute("aria-hidden", "true");
  const reason = document.createElement("span");
  reason.className = "learning-step-reason";
  reason.setAttribute("role", "status");
  reason.setAttribute("aria-live", "polite");
  reason.textContent = reasonText;
  document.body.append(root, reason);
  return { root, reason };
}

function positionLearningStepArrow(arrow: LearningStepArrow, source: HTMLElement, destination: HTMLElement) {
  const sourceBounds = source.getBoundingClientRect();
  const destinationBounds = destination.getBoundingClientRect();
  const visible = source.isConnected
    && destination.isConnected
    && sourceBounds.width > 0
    && sourceBounds.height > 0
    && destinationBounds.width > 0
    && destinationBounds.height > 0;
  arrow.root.hidden = !visible;
  arrow.reason.hidden = !visible;
  if (!visible) return;

  const sourceX = sourceBounds.left + sourceBounds.width / 2;
  const sourceY = sourceBounds.top + sourceBounds.height / 2;
  const destinationX = destinationBounds.left + destinationBounds.width / 2;
  const destinationY = destinationBounds.top + destinationBounds.height / 2;
  const deltaX = destinationX - sourceX;
  const deltaY = destinationY - sourceY;
  const centerDistance = Math.max(1, Math.hypot(deltaX, deltaY));
  const directionX = deltaX / centerDistance;
  const directionY = deltaY / centerDistance;
  const sourcePadding = Math.min(sourceBounds.width, sourceBounds.height) / 2 + 9;
  const destinationPadding = Math.min(destinationBounds.width, destinationBounds.height) / 2 + 11;
  const startX = sourceX + directionX * Math.min(sourcePadding, centerDistance * 0.24);
  const startY = sourceY + directionY * Math.min(sourcePadding, centerDistance * 0.24);
  const endX = destinationX - directionX * Math.min(destinationPadding, centerDistance * 0.24);
  const endY = destinationY - directionY * Math.min(destinationPadding, centerDistance * 0.24);
  const lineDistance = Math.max(18, Math.hypot(endX - startX, endY - startY));
  const angle = Math.atan2(endY - startY, endX - startX);
  arrow.root.style.left = `${startX}px`;
  arrow.root.style.top = `${startY}px`;
  arrow.root.style.width = `${lineDistance}px`;
  arrow.root.style.transform = `rotate(${angle}rad)`;

  const midpointX = startX + (endX - startX) / 2;
  const marginX = arrow.reason.offsetWidth / 2 + 12;
  const labelX = Math.max(marginX, Math.min(window.innerWidth - marginX, midpointX));
  // Keep the coach and the whole message clear of both highlighted slots.
  const height = arrow.reason.offsetHeight;
  const above = Math.min(sourceBounds.top, destinationBounds.top) - 14;
  const below = Math.max(sourceBounds.bottom, destinationBounds.bottom) + 14 + height;
  const labelY = above >= height + 12 ? above : Math.min(window.innerHeight - 12, below);
  arrow.reason.style.left = `${labelX}px`;
  arrow.reason.style.top = `${labelY}px`;
}

function learningActionTargets(game: GameSnapshot, action: GameAction): HTMLElement[] {
  const elements = learningElements();
  const matches = (predicate: (element: HTMLElement) => boolean) => elements.filter(predicate);
  const tokenTarget = "tokenId" in action
    ? matches((element) => element.dataset.learningTokenId === action.tokenId
      && (!("source" in action) || element.dataset.learningTokenSource === action.source))
    : [];

  if (action.type === "autoChooseOpeningCards") {
    return (action.cardIds ?? []).flatMap((cardId) => matches((element) => element.dataset.learningCardId === cardId));
  }
  if (action.type === "pickGuest") {
    return matches((element) => element.dataset.learningGuestId === action.guestId);
  }
  if (action.type === "endTurn" || action.type === "passBlockedTurn") {
    return matches((element) => element.dataset.learningAction === (action.type === "endTurn" ? "end" : "pass"));
  }
  if (action.type === "convertReserve") {
    return matches((element) => element.dataset.learningAction === "convert");
  }
  if (action.type === "placeToken" || action.type === "takeAndPlaceMarketToken") {
    const player = game.players.find((entry) => entry.uid === action.playerUid);
    const recipe = player?.activeRecipes.find((entry) => entry.instanceId === action.recipeId);
    const slotType = recipe?.slots.find((slot) => slot.slotId === action.slotId)?.type;
    const placementTarget = matches((element) => element.dataset.ingredientDropTarget === "true"
      && element.dataset.playerUid === action.playerUid
      && element.dataset.recipeId === action.recipeId
      && (element.dataset.slotId === action.slotId || (slotType !== undefined && element.dataset.slotType === slotType)));
    return placementTarget.slice(0, 1);
  }
  return tokenTarget.slice(0, 1);
}

function HelperReminder(props: {
  game: GameSnapshot;
}) {
  const latestHelper = props.game.usedHelpers[props.game.usedHelpers.length - 1];
  const helper = latestHelper?.helper ?? null;
  const eventKey = (latestHelper ? `${props.game.turnStartedAt}-${latestHelper.id}` : null);
  const seenEventKey = useRef<string | null>(null);
  const [notice, setNotice] = useState<{ eventKey: string; helper: HelperType } | null>(null);

  useEffect(() => {
    if (!eventKey || !helper) {
      return;
    }
    if (seenEventKey.current === eventKey) {
      return;
    }

    seenEventKey.current = eventKey;
    setNotice({ eventKey, helper });
    const timeout = window.setTimeout(() => {
      setNotice((current) => (current?.eventKey === eventKey ? null : current));
    }, 8_200);

    return () => window.clearTimeout(timeout);
  }, [eventKey, helper]);

  if (!eventKey || !notice) {
    return null;
  }

  const damage = !isBossParty(props.game) && !!(props.game.campaign?.crown || isVoidDuel(props.game));
  const rival = props.game.currentPlayerIndex ? activePlayer(props.game).displayName : undefined;
  return (
    <div className="helper-reminder" key={notice.eventKey} role="status" aria-live="polite">
      <strong>{HELPERS[notice.helper].label}</strong>
      <span>{props.game.campaign
        ? campaignHelperHint(notice.helper, !damage, rival)
        : HELPERS[notice.helper].activation}</span>
    </div>
  );
}

function campaignHelperHint(helper: HelperType, points:boolean, rival?:string) {
  switch (helper) {
    case "bandana": return rival ? rival+" gets 2 Universal Drops" : "Gain 2 Universal Drops";
    case "kirby": return rival ? rival+" takes every available chip" : "Take every available chip";
    case "dedede":
    case "meta": {
      if (points && !rival) return HELPERS[helper].activation;
      const value = helper === "dedede" ? 2 : 3;
      const target = helper === "dedede" ? (rival ? "on their sweets" : "on your sweets") : "given away";
      return `3 extra picks · ${value} ${points ? "points" : "damage"} per new board chip ${target}. Trades give no bonus.`;
    }
  }
}

function DeckEmptyWarning(props: { game: GameSnapshot }) {
  const finalDraw =
    props.game.phase === "making" &&
    props.game.recipeDeck.length === 0 &&
    props.game.players.every((player) => player.activeRecipes.length > 0) &&
    props.game.lastCardMovement?.kind === "sweet"
      ? props.game.lastCardMovement
      : null;
  const eventKey = finalDraw?.id ?? null;
  const seenEventKey = useRef<string | null>(null);
  const [visibleEventKey, setVisibleEventKey] = useState<string | null>(null);

  useEffect(() => {
    if (!eventKey || seenEventKey.current === eventKey) {
      return;
    }

    seenEventKey.current = eventKey;
    setVisibleEventKey(eventKey);
    const timeout = window.setTimeout(() => {
      setVisibleEventKey((current) => (current === eventKey ? null : current));
    }, DECK_EMPTY_WARNING_MS);

    return () => window.clearTimeout(timeout);
  }, [eventKey]);

  if (!eventKey || visibleEventKey !== eventKey) {
    return null;
  }

  return (
    <div className="deck-empty-warning" role="status" aria-live="polite">
      <strong>Sweets deck empty</strong>
      <span>Sweets Making will end as soon as the first player completes all their remaining sweets and finishes their turn.</span>
    </div>
  );
}

function OpeningDraftWaiting(props: { game: GameSnapshot; perspectivePlayerUid: string | null }) {
  if (props.game.phase !== "openingDraft" || !props.perspectivePlayerUid) {
    return null;
  }
  const localDraft = setupDraftForPlayer(props.game, props.perspectivePlayerUid);
  if (!localDraft?.confirmed) {
    return null;
  }
  const waitingPlayers = pendingSetupDraftPlayers(props.game).filter(
    (player) => player.uid !== props.perspectivePlayerUid,
  );
  if (waitingPlayers.length === 0) {
    return null;
  }
  const names = waitingPlayers.map((player) => player.displayName);
  const playerLabel = names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

  return (
    <div className="opening-draft-waiting" role="status" aria-live="polite">
      <strong>{playerLabel}</strong>
      <span>{waitingPlayers.length === 1 ? "is" : "are"} still selecting their sweets</span>
    </div>
  );
}

function TurnTimer(props: {
  durationMs: number | null;
  enabled: boolean;
  game: GameSnapshot;
  onAction: (action: GameAction) => Promise<void>;
}) {
  const [now, setNow] = useState(() => Date.now());
  const turnStartedAt = props.game.turnStartedAt;
  const durationMs = props.durationMs ?? 0;

  useEffect(() => {
    if (!props.enabled || durationMs <= 0 || props.game.phase !== "making" || turnStartedAt <= 0) {
      return;
    }

    let interval: number | null = null;
    const deadlineAt = turnStartedAt + durationMs;
    const warningAt = deadlineAt - Math.min(TURN_WARNING_WINDOW_MS, durationMs);
    const startVisibleCountdown = () => {
      setNow(Date.now());
      interval = window.setInterval(() => setNow(Date.now()), 250);
    };
    const warningDelay = Math.max(0, warningAt - Date.now());
    const warningTimeout = window.setTimeout(startVisibleCountdown, warningDelay);
    const deadlineTimeout = window.setTimeout(() => {
      void props.onAction({ type: "timeoutTurn", turnStartedAt });
    }, Math.max(0, deadlineAt - Date.now()));

    return () => {
      window.clearTimeout(warningTimeout);
      window.clearTimeout(deadlineTimeout);
      if (interval !== null) {
        window.clearInterval(interval);
      }
    };
  }, [durationMs, props.enabled, props.game.phase, props.onAction, turnStartedAt]);

  const deadlineAt = turnStartedAt + durationMs;
  const warningAt = deadlineAt - Math.min(TURN_WARNING_WINDOW_MS, durationMs);
  if (!props.enabled || durationMs <= 0 || props.game.phase !== "making" || turnStartedAt <= 0 || now < warningAt) {
    return null;
  }

  const secondsLeft = Math.max(0, Math.ceil((deadlineAt - now) / 1000));
  return (
    <span className="turn-timer" role="timer" aria-label={secondsLeft === 1 ? "1 second remains" : `${secondsLeft} seconds remain`}>
      {`0:${String(secondsLeft).padStart(2, "0")}`}
    </span>
  );
}

function PartyMode(props: {
  album?: SoloProgress;
  busy: boolean;
  cheatMode: boolean;
  game: GameSnapshot;
  isMyTurn: boolean;
  perspectivePlayerUid: string | null;
  profileAvatar: ProfileAvatar;
  onAction: (action: GameAction) => Promise<void>;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
}) {
  const current = activePlayer(props.game);
  const canPick = props.game.phase === "party" && props.isMyTurn && !props.busy;
  const remainingPicks = Math.max(0, props.game.partyQueue.length - props.game.partyCursor);
  const completedPicks = props.game.players.reduce((total, player) => total + player.guests.length, 0);
  const mats = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // Scroll only the player area. Keep the choices and timer in view.
    const grid = mats.current;
    const seat = grid?.querySelector<HTMLElement>(".is-current-party-player");
    if (!grid || !seat || grid.scrollHeight <= grid.clientHeight) return;
    const offset = seat.getBoundingClientRect().top - grid.getBoundingClientRect().top;
    if (offset < 0) grid.scrollTop += offset;
    else if (offset + seat.offsetHeight > grid.clientHeight) grid.scrollTop += offset + seat.offsetHeight - grid.clientHeight;
  }, [current.uid]);

  return (
    <div className="party-mode">
      <section className="party-table" aria-label="Guest party">
        <div className="party-head">
          {isBossParty(props.game) ? <Suspense fallback={<span aria-hidden="true" className="party-rivals"/>}>
            <PartyRivals arena={props.game.campaign?.crown?.arena} invited={completedPicks}/>
          </Suspense> : <img src="/cafe/kirby-waddle-dee-cafe.webp" alt="" />}
          <h2>Guest party</h2>
          <div className="party-stats" aria-label="Party progress">
            <span><strong>{completedPicks}</strong> invited</span>
            <span><strong>{remainingPicks}</strong> left</span>
          </div>
          <progress aria-label="Invitations made" value={completedPicks} max={Math.max(1, completedPicks + remainingPicks)} />
        </div>

        <div className="guest-choice-row">
          {Array.from({ length: 3 }).map((_, index) => {
            const guest = props.game.openGuests[index];
            return guest ? (
              <GuestChoiceCard
                album={props.isMyTurn ? props.album : undefined}
                busy={props.busy}
                canPick={canPick}
                currentPlayer={current}
                guest={guest}
                game={props.game}
                key={guest.instanceId}
                sourceIndex={index}
                onPick={() => void props.onAction({ type: "pickGuest", guestId: guest.instanceId })}
              />
            ) : (
              <span
                className="guest-choice-placeholder"
                data-card-source={`open-guest-${index}`}
                key={`empty-guest-${index}`}
                aria-hidden="true"
              />
            );
          })}
          <div className="guest-choice-tooltip-anchor guest-blind">
            <button
              className="guest-deck-choice"
              data-empty={props.game.guestDeck.length === 0 || undefined}
              data-card-source="guest-deck"
              data-learning-guest-id="blind"
              type="button"
              aria-label={`Blind invite, ${props.game.guestDeck.length} available`}
              disabled={!canPick || props.game.guestDeck.length === 0}
              onClick={() => void props.onAction({ type: "pickGuest", guestId: "blind" })}
            >
              <img src={DECK_ART.guestBack} alt="" />
            </button>
            <span className="guest-choice-caption">
              <strong>Blind invite</strong>
              <small>{props.game.guestDeck.length} {props.game.heldGuests?.length ? "available" : "in deck"}</small>
            </span>
          </div>
        </div>

        {props.game.phase === "party" && (
          <div className="party-news">
            <h3>Party news</h3>
            <RecentActivity entries={props.game.log} />
          </div>
        )}
      </section>

      <section
        className="party-player-grid"
        ref={mats}
        aria-label="Player guest scores"
        data-players={props.game.players.length}
      >
        {props.game.players.map((player) => (
          <PartyPlayerPanel
            busy={props.busy}
            cheatMode={props.cheatMode}
            game={props.game}
            key={player.uid}
            player={player}
            profileAvatar={player.uid === props.perspectivePlayerUid ? props.profileAvatar : undefined}
            onCheatAction={props.onCheatAction}
          />
        ))}
      </section>
    </div>
  );
}

function GuestChoiceCard(props: {
  game: GameSnapshot;
  album?: SoloProgress;
  busy: boolean;
  canPick: boolean;
  currentPlayer: PlayerState;
  guest: GuestCard;
  sourceIndex: number;
  onPick: () => void;
}) {
  const projectedPoints = scoreGuestForPlayer(props.currentPlayer, props.guest);
  const entry = scoringInvitation(props.album, props.guest.id, projectedPoints);
  const rivals = !projectedPoints && props.canPick ? rivalGuestValues(props.game,props.guest) : [];
  const hint = entry ? "Invite " + props.guest.name + " to earn this pin at the end of the game."
    : rivals.length ? "Inviting this guest keeps these points from your rivals. " +
      rivals.map(rival=>`${rival.name} +${rival.points}`).join(" · ") : undefined;

  return (
    <div className={`guest-choice-tooltip-anchor ${guestClassName(props.guest)}`}>
      <button
        className={`guest-choice-card ${guestClassName(props.guest)}`}
        title={hint} aria-description={hint}
        data-card-source={`open-guest-${props.sourceIndex}`}
        data-learning-guest-id={props.guest.instanceId}
        type="button"
        disabled={props.busy || !props.canPick}
        aria-label={`${props.guest.name} scores ${projectedPoints} for ${props.currentPlayer.displayName}`}
        onClick={props.onPick}
      >
        <img src={guestArt(props.guest)} alt="" />
        {entry && <Pin id={entry.pin} />}
      </button>
      <span className="guest-choice-caption">
        <strong>{props.guest.name}</strong>
        <small>+{projectedPoints} {projectedPoints === 1 ? "point" : "points"}</small>
        {rivals.length > 0 && <b className="guest-block" title={hint}>Block {rivals[0].points} · {rivals[0].name}</b>}
      </span>
    </div>
  );
}

type GuestTooltipPosition = {
  left: number;
  placement: "above" | "below";
  top: number;
};

function useGuestCardTooltip(name: string, points: number) {
  const anchorRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<GuestTooltipPosition | null>(null);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const tooltip = tooltipRef.current;
    if (!anchor || !tooltip) {
      return;
    }

    const anchorBox = anchor.getBoundingClientRect();
    const tooltipWidth = tooltip.offsetWidth;
    const tooltipHeight = tooltip.offsetHeight;
    const viewportGutter = 12;
    const anchorCenter = anchorBox.left + anchorBox.width / 2;
    const halfWidth = tooltipWidth / 2;
    const left = Math.min(
      Math.max(anchorCenter, halfWidth + viewportGutter),
      window.innerWidth - halfWidth - viewportGutter,
    );
    const placement = anchorBox.top >= tooltipHeight + 20 ? "above" : "below";

    setPosition({
      left,
      placement,
      top: placement === "above" ? anchorBox.top - 10 : anchorBox.bottom + 10,
    });
  }, []);

  useLayoutEffect(() => {
    if (!visible) {
      return;
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [updatePosition, visible]);

  const show = useCallback(() => setVisible(true), []);
  const hide = useCallback(() => setVisible(false), []);
  const portal =
    visible && typeof document !== "undefined"
      ? createPortal(
          <div
            className={`guest-character-tooltip guest-character-tooltip--${position?.placement ?? "above"} ${position ? "is-positioned" : ""}`}
            id={id}
            ref={tooltipRef}
            role="tooltip"
            style={
              {
                left: position?.left ?? 0,
                top: position?.top ?? 0,
              } as CSSProperties
            }
          >
            <strong className="guest-character-tooltip__name">{name}</strong>
            <span className="guest-character-tooltip__points">
              {points} {points === 1 ? "point" : "points"}
            </span>
          </div>,
          document.body,
        )
      : null;

  return { anchorRef, hide, id, portal, show, visible };
}

function PartyPlayerPanel(props: {
  busy: boolean;
  cheatMode: boolean;
  game: GameSnapshot;
  player: PlayerState;
  profileAvatar?: ProfileAvatar;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
}) {
  const counts = countRecipesByColor(props.player.completedRecipes);
  const liveGuestScore = props.game.phase === "finished" ? props.player.guestScore : props.player.guests.reduce((sum, guest) => sum + scoreGuestForPlayer(props.player, guest, counts), 0);
  const cooking = props.game.phase === "finished" ? props.player.score - props.player.guestScore : props.player.score;
  const printed = printedPoints(props.player.completedRecipes);
  const totalScore = props.game.phase === "finished" ? props.player.score : props.player.score + liveGuestScore;
  const isCurrent = props.game.phase === "party" && activePlayer(props.game).uid === props.player.uid;
  const invites = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (invites.current) invites.current.scrollLeft = invites.current.scrollWidth;
  }, [props.player.guests.length]);

  return (
    <article className={`party-player-panel ${isCurrent ? "is-current-party-player" : ""}`} data-party-player-uid={props.player.uid}>
      <div className="party-player-head">
        <span>
          <PlayerAvatarImage player={props.player} profileAvatar={props.profileAvatar}
            soul={isVoidDuel(props.game) && props.player.controller==="ai"}/>
        </span>
        <div>
          <h3>{props.player.displayName}</h3>
          {isCurrent && <small>Inviting now</small>}
        </div>
        <CheatScoreEditor
          disabled={props.busy}
          enabled={props.cheatMode}
          score={totalScore}
          onCommit={(score) => {
            const nextScore = props.game.phase === "party" ? Math.max(0, score - liveGuestScore) : score;
            void props.onCheatAction(
              { type: "cheatSetScore", playerUid: props.player.uid, score: nextScore },
              {
                label: `Undo ${props.player.displayName} score`,
                action: { type: "cheatSetScore", playerUid: props.player.uid, score: props.player.score },
              },
            );
          }}
        />
      </div>

      <div className="party-score-line">
        <span className="party-cooking" title="Cooking includes printed points, gifts and bonuses.">Cooking <b>{cooking}</b>
          <small>Printed <b>{printed}</b></small>
        </span>
        <span>Guests <b>{liveGuestScore}</b></span>
        <span><i aria-hidden="true">♥</i> <span className="visually-hidden">Hearts</span>{props.player.hearts}</span>
      </div>

      <div className="party-color-line" aria-label={`${props.player.displayName} sweets by color`}>
        {(["pink", "blue", "yellow", "brown"] as SweetColor[]).map((color) => (
          <span className={`party-color-chip recipe-${color}`} key={color} title={formatCount(counts[color], `${color} sweet`)}>
            <span className="visually-hidden">{color}</span>{counts[color]}
          </span>
        ))}
      </div>

      <PartySweetsHistory recipes={props.player.completedRecipes} />

      <section className="party-invites">
        <strong>Guests · {props.player.guests.length} / {props.player.guestQuota}</strong>
        <div ref={invites} className="drafted-guest-row" aria-label={`${props.player.displayName} invited guests`}>
          {props.player.guests.length ? (
            props.player.guests.map((guest) => (
              <GuestMiniCard
                arriving={
                  props.game.lastCardMovement?.kind === "guest" &&
                  props.game.lastCardMovement.targetInstanceId === guest.instanceId &&
                  props.game.lastCardMovement.targetPlayerUid === props.player.uid
                }
                guest={guest}
                key={guest.instanceId}
                playerUid={props.player.uid}
                points={scoreGuestForPlayer(props.player, guest, counts)}
              />
            ))
          ) : (
            <span className="empty-guest-slot">No guests yet</span>
          )}
        </div>
      </section>
    </article>
  );
}

function PartySweetsHistory(props: { recipes: CompletedRecipe[] }) {
  return (
    <section className="party-sweets-history" aria-label="Sweets completed in order">
      <strong>Sweets · {props.recipes.length}</strong>
      {props.recipes.length ? (
        <SweetSequence recipes={props.recipes} mode="party" />
      ) : (
        <span className="empty-sweets-slot">No sweets served</span>
      )}
    </section>
  );
}

function GuestMiniCard(props: {
  arriving: boolean;
  guest: GuestCard;
  playerUid: string;
  points: number;
}) {
  const tooltip = useGuestCardTooltip(props.guest.name, props.points);

  return (
    <>
      <article
        className={`guest-mini-card ${guestClassName(props.guest)} ${props.arriving ? "is-card-flight-destination" : ""}`}
        data-guest-card-id={props.guest.instanceId}
        data-guest-player-uid={props.playerUid}
        ref={(node) => {
          tooltip.anchorRef.current = node;
        }}
        tabIndex={0}
        aria-label={`${props.guest.name}, ${formatCount(props.points, "point")}`}
        aria-describedby={tooltip.visible ? tooltip.id : undefined}
        onPointerEnter={tooltip.show}
        onPointerLeave={tooltip.hide}
        onFocus={tooltip.show}
        onBlur={tooltip.hide}
      >
        <img src={guestArt(props.guest)} alt="" />
      </article>
      {tooltip.portal}
    </>
  );
}

const FINAL_FIREWORK_BURSTS = [
  { x: "12%", y: "28%", delay: 0, scale: 1.24 },
  { x: "86%", y: "26%", delay: 120, scale: 1.14 },
  { x: "27%", y: "70%", delay: 430, scale: 1.02 },
  { x: "73%", y: "68%", delay: 560, scale: 1.18 },
  { x: "49%", y: "16%", delay: 860, scale: 0.94 },
  { x: "8%", y: "80%", delay: 1140, scale: 1.08 },
  { x: "91%", y: "77%", delay: 1270, scale: 1.16 },
  { x: "37%", y: "34%", delay: 1530, scale: 0.88 },
  { x: "64%", y: "38%", delay: 1660, scale: 0.92 },
] as const;

const FINAL_FIREWORK_COLORS = ["#ffe56b", "#ff6fcb", "#73f1e6", "#78cfff", "#b694ff", "#fff8d2"] as const;

const FINAL_CONFETTI_COLORS = ["#ff63bd", "#ffdf58", "#52d9c4", "#61bfff", "#a986ff", "#fff1ae"] as const;

function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function createFinalConfettiParticle(): CSSProperties {
  const duration = randomBetween(4.4, 7.2);
  const spinDirection = Math.random() < 0.5 ? -1 : 1;
  const spin = spinDirection * randomBetween(620, 1320);

  return {
    "--confetti-x": `${randomBetween(-1, 101).toFixed(2)}%`,
    "--confetti-delay": `${randomBetween(-duration, -0.08).toFixed(2)}s`,
    "--confetti-duration": `${duration.toFixed(2)}s`,
    "--confetti-color": FINAL_CONFETTI_COLORS[Math.floor(Math.random() * FINAL_CONFETTI_COLORS.length)],
    "--confetti-tilt": `${randomBetween(-180, 180).toFixed(1)}deg`,
    "--confetti-drift-one": `${randomBetween(-110, 110).toFixed(1)}px`,
    "--confetti-drift-two": `${randomBetween(-150, 150).toFixed(1)}px`,
    "--confetti-drift-three": `${randomBetween(-190, 190).toFixed(1)}px`,
    "--confetti-drift-four": `${randomBetween(-220, 220).toFixed(1)}px`,
    "--confetti-spin-one": `${(spin * randomBetween(0.14, 0.3)).toFixed(1)}deg`,
    "--confetti-spin-two": `${(spin * randomBetween(0.38, 0.58)).toFixed(1)}deg`,
    "--confetti-spin-three": `${(spin * randomBetween(0.66, 0.86)).toFixed(1)}deg`,
    "--confetti-spin-four": `${spin.toFixed(1)}deg`,
    "--confetti-width": `${randomBetween(5, 10).toFixed(1)}px`,
    "--confetti-height": `${randomBetween(9, 19).toFixed(1)}px`,
    "--confetti-opacity": randomBetween(0.78, 1).toFixed(2),
    "--confetti-bend": `${randomBetween(0, 24).toFixed(1)}%`,
  } as CSSProperties;
}

function FinalPlacementFireworks() {
  return (
    <div className="final-placement-fireworks" aria-hidden="true">
      {FINAL_FIREWORK_BURSTS.map((burst, burstIndex) => (
        <span
          className="final-placement-fireworks__burst"
          key={`${burst.x}-${burst.y}`}
          style={
            {
              "--burst-x": burst.x,
              "--burst-y": burst.y,
              "--burst-delay": `${burst.delay}ms`,
              "--burst-scale": burst.scale,
              "--burst-color": FINAL_FIREWORK_COLORS[burstIndex % FINAL_FIREWORK_COLORS.length],
            } as CSSProperties
          }
        >
          {Array.from({ length: 20 }).map((_, sparkIndex) => (
            <i
              key={sparkIndex}
              style={
                {
                  "--spark-angle": `${sparkIndex * 18 + burstIndex * 7}deg`,
                  "--spark-delay": `${burst.delay + (sparkIndex % 4) * 14}ms`,
                  "--spark-travel": `${-(116 + (sparkIndex % 5) * 14)}px`,
                  "--spark-length": `${18 + (sparkIndex % 4) * 4}px`,
                  "--spark-color": FINAL_FIREWORK_COLORS[(sparkIndex + burstIndex) % FINAL_FIREWORK_COLORS.length],
                } as CSSProperties
              }
            />
          ))}
        </span>
      ))}
    </div>
  );
}

function finalInvite(game: GameSnapshot, viewer: string | null) {
  const move = game.lastCardMovement;
  if (move?.kind !== "guest" || !move.targetInstanceId) return;
  const host = game.players.find(player => player.uid === move.targetPlayerUid);
  const guest = host?.guests.find(card => card.instanceId === move.targetInstanceId);
  if (!host || !guest) return;
  const who = host.uid === viewer ? "You" : host.displayName;
  return `${who} ${move.source === "guestDeck" ? "drew" : "invited"} ${guest.name} (+${scoreGuestForPlayer(host, guest)})`;
}

function FinalResults(props: {
  busy: boolean;
  currentStage: StageStatus | null;
  game: GameSnapshot;
  perspectivePlayerUid: string | null;
  profileAvatar: ProfileAvatar;
  solo: boolean;
  isHost: boolean;
  soloReport: SoloPostgameReport | null;
  onLeaveRoom: () => Promise<void>;
  onRematch: () => Promise<void>;
  onReturnToLobby: () => Promise<void>;
}) {
  const resultsRef = useRef<HTMLElement | null>(null);
  const [medalHoverKey, setMedalHoverKey] = useState(0);
  const confettiParticles = useMemo(
    () => props.currentStage ? [] : Array.from({ length: 64 }, createFinalConfettiParticle),
    [props.currentStage],
  );
  useEffect(() => {
    resultsRef.current?.focus({ preventScroll: true });
  }, []);
  const standings = [...props.game.players].sort((left, right) => right.score - left.score || left.seat - right.seat);
  const highScore = standings[0]?.score ?? 0;
  const winners = standings.filter((player) => player.score === highScore);
  const perspectivePlayer = standings.find((player) => player.uid === props.perspectivePlayerUid) ?? null;
  const awardedPlayer = perspectivePlayer ?? winners[0] ?? null;
  const rankFor = (player: PlayerState) => standings.findIndex((other) => other.score === player.score) + 1;
  const awardedRank = awardedPlayer ? rankFor(awardedPlayer) : 1;
  const awardedMedal = medalTierForRank(awardedRank);
  const tied = standings.filter((player) => player.score === awardedPlayer?.score).length > 1;
  const finish = props.currentStage;
  const lastInvite = finish && finalInvite(props.game, props.perspectivePlayerUid);
  const headline = perspectivePlayer
    ? awardedRank === 1
      ? winners.length > 1
        ? "You tied for first!"
        : "You win!"
      : `${tied ? "You tied for" : "You finish"} ${ordinal(awardedRank)}!`
    : winners.length > 1
      ? `${winners.map((player) => player.displayName).join(" and ")} share the win!`
      : `${winners[0]?.displayName ?? "Dream Land"} wins!`;
  const servedCount = props.game.players.reduce((total, player) => total + player.completedRecipes.length, 0);
  const invitedCount = props.game.players.reduce((total, player) => total + player.guests.length, 0);
  const placement = `${tied ? "Tied for " : ""}${ordinal(awardedRank)} place`;

  return (
    <section className="final-results" data-stage-result={finish ? (finish.goal.done ? "cleared" : "retry") : undefined}
      aria-labelledby="final-results-heading" ref={resultsRef} tabIndex={-1}>
      {finish ? <StageFinish status={finish} /> : (
        <header className="final-results__hero" data-medal={awardedMedal}>
          {awardedRank === 1 && (
            <>
              <FinalPlacementFireworks />
              <div className="final-results__confetti" aria-hidden="true">
                {confettiParticles.map((particle, index) => <i key={index} style={particle} />)}
              </div>
            </>
          )}
          {awardedRank <= 2 && <div className="award-rays" aria-hidden="true" />}
          <AwardCollection player={awardedPlayer}>
            <div className="award-lockup">
              {awardedMedal && (
                <figure className={`final-results__medal is-${awardedMedal}`}>
                  <span className="final-results__medal-art" onPointerEnter={(event) => {
                    if (awardedRank <= 3 && event.pointerType === "mouse") setMedalHoverKey((current) => current + 1);
                  }}>
                    {awardedMedal !== "bronze" && <MedalHalo tier={awardedMedal} />}
                    <img src={medalArt(awardedMedal)} alt={`${medalTierLabel(awardedMedal)} Medal`} />
                    {awardedRank <= 3 && <MedalGlint art={medalArt(awardedMedal)} hoverKey={medalHoverKey} />}
                  </span>
                </figure>
              )}
              <h2 id="final-results-heading">{headline}</h2>
              <div className="award-ribbon">
                {awardedRank === 1 && <strong>{placement}</strong>}
                <span>{formatCount(awardedPlayer?.score ?? 0, "point")}</span>
              </div>
            </div>
          </AwardCollection>
        </header>
      )}
      <div className="final-results__body">
        {props.solo && props.soloReport && <StageRewards report={props.soloReport} status={finish} />}
        <div className="final-results__actions">
          {props.solo ? (
            <button className="final-results__rematch" data-sfx={finish ? "stage-play" : undefined} disabled={props.busy} type="button" onClick={() => void props.onRematch()}>
              {finish ? "Replay stage" : "Quick Rematch"}
            </button>
          ) : null}
          {props.isHost ? (
            <button className="c2 final-results__lobby" disabled={props.busy} type="button" onClick={() => void props.onReturnToLobby()}>
              {finish ? "Stage select" : props.solo ? "Choose Next Game" : "Return Party to Lobby"}
            </button>
          ) : (
            <span className="final-results__waiting">Waiting for the host to return the party</span>
          )}
          <button className="c8 final-results__leave" disabled={props.busy} type="button" onClick={() => void props.onLeaveRoom()}>
            {props.solo ? "Exit Game" : "Leave Room"}
          </button>
        </div>

        <ol className="final-standings" aria-label="Final standings">
          {standings.map((player) => {
            const rank = rankFor(player);
            const makingScore = player.score - player.guestScore;
            const recipePoints = printedPoints(player.completedRecipes);
            const kitchenBonus = makingScore - recipePoints;
            const isPerspective = player.uid === props.perspectivePlayerUid;
            const movement = finish ? null : props.game.lastCardMovement;
            const stageTie = !!finish && winners.length > 1 && rank === 1;
            const playerMedal = stageTie ? undefined : medalTierForRank(rank);
            return (
              <li
                className={`${rank === 1 && !stageTie ? "is-winner" : ""} ${isPerspective ? "is-you" : ""}`}
                data-medal={playerMedal}
                data-party-player-uid={player.uid}
                key={player.uid}
              >
                <div className="standing-top">
                  <AwardCollection
                    player={player}
                    arrivingGuestId={movement?.kind === "guest" && movement.targetPlayerUid === player.uid ? movement.targetInstanceId : undefined}
                    nameplate={
                      <>
                        {playerMedal && <img src={medalArt(playerMedal)} alt={`${medalTierLabel(playerMedal)} medal`} />}
                        <strong>{player.displayName}{isPerspective && <small> (you)</small>}</strong>
                        <span>{stageTie ? "Tied" : ordinal(rank)}</span>
                      </>
                    }
                  >
                    <span className="final-standing__avatar">
                      <PlayerAvatarImage player={player} profileAvatar={isPerspective ? props.profileAvatar : undefined} />
                    </span>
                  </AwardCollection>
                </div>
                <strong className="final-standing__score">{player.score} <small>{player.score === 1 ? "pt" : "pts"}</small></strong>
                <div className="score-mix" aria-hidden="true">
                  <i style={{ flex: Math.max(0, makingScore) }} />
                  <i style={{ flex: Math.max(0, player.guestScore) }} />
                </div>
                <div className="standing-split">
                  <span>Cooking <b>{makingScore}</b></span>
                  <span>Guests <b>{player.guestScore}</b></span>
                </div>
                <p>{recipePoints} printed · {kitchenBonus} other · <span aria-label={formatCount(player.hearts, "heart")}>♥ {player.hearts}</span></p>
              </li>
            );
          })}
        </ol>

        <p className="final-results__totals">
          {formatCount(servedCount, "sweet")} served <span aria-hidden="true">✦</span> {formatCount(invitedCount, "guest")} invited
          <small>{lastInvite || <>Card designs · {RECIPE_LIBRARY.length} sweets and {GUEST_LIBRARY.length} guests</>}</small>
        </p>
        {props.solo && props.soloReport && <SoloPostgamePanel report={props.soloReport} />}
      </div>
    </section>
  );
}

function SoloPostgamePanel(props: { report: SoloPostgameReport }) {
  return (
    <section className="solo-postgame" aria-label="Service review">
      {props.report.outcome && !props.report.stageStatus ? (
        <header className={`solo-postgame__objective ${props.report.outcome.passed ? "is-cleared" : "is-progress"}`}>
          <span><small>Match objective</small><strong>{props.report.outcome.objectiveLabel}</strong></span>
          <span><b>{props.report.outcome.passed ? "Cleared" : "Progress saved"}</b><small>{props.report.outcome.progressLabel}</small></span>
        </header>
      ) : null}
      <details className="cafe-notes" onToggle={event => {
        if (props.report.stageStatus && event.currentTarget.open) {
          event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }}>
        <summary><CafeCoach /><span className="cafe-notes__headline">Café Coach · {props.report.headline}</span></summary>
        <div className="solo-postgame__coach">
          <header>
            <p>{props.report.summary}</p>
          </header>
          {props.report.pivotal.length ? (
            <ol>
              {props.report.pivotal.map((decision, index) => (
                <li key={`${decision.actionKey}-${index}`}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <p><small>Your move</small><strong>{capitalizeSoloText(decision.chosenLabel)}</strong></p>
                  <p><small>Stronger line</small><strong>{capitalizeSoloText(decision.recommendedLabel)}</strong></p>
                  <p>{decision.recommendationReasons[0]}</p>
                </li>
              ))}
            </ol>
          ) : props.report.measuredDecisions > 0 ? (
            <p className="solo-postgame__clean-service">No large differences among the choices the coach graded.</p>
          ) : (
            <p className="solo-postgame__clean-service">The coach had no graded choices to compare in this game.</p>
          )}
        </div>
        <dl className="solo-postgame__stats">
          {props.report.stats.map((stat) => (
            <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value}</dd><small>{stat.note}</small></div>
          ))}
        </dl>
      </details>
    </section>
  );
}

function medalTierForRank(rank: number): MedalTier | undefined {
  if (rank === 1) return "platinum";
  if (rank === 2) return "gold";
  if (rank === 3) return "silver";
  if (rank === 4) return "bronze";
  return undefined;
}

function medalTierLabel(tier: MedalTier): string {
  return `${tier.charAt(0).toUpperCase()}${tier.slice(1)}`;
}

function ordinal(value: number): string {
  const suffix = value % 10 === 1 && value % 100 !== 11 ? "st" : value % 10 === 2 && value % 100 !== 12 ? "nd" : value % 10 === 3 && value % 100 !== 13 ? "rd" : "th";
  return `${value}${suffix}`;
}

function freshSoloSeed() {
  const values = new Uint32Array(1);
  globalThis.crypto?.getRandomValues?.(values);
  return values[0] || (Date.now() >>> 0);
}

function capitalizeSoloText(value: string) {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : value;
}

function formatLobbyDuration(durationMs: number): string {
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function guestClassName(guest: GuestCard): string {
  if (guest.type === "color") {
    return `recipe-${guest.color}`;
  }
  return "guest-special";
}

function initialProfileForAvatar(
  avatar: ProfileAvatar, profileFlame: ProfileFlame | null, profilePin: PinId | null, preferredBoard?: BoardColor,
): PlayerProfileUpdate {
  const style = { profileFlame, profilePin, preferredBoard };
  return avatar.kind === "custom" ? { ...style, avatarImage: avatar.src } : { ...style, character: avatar.id };
}

function liveProfileForAvatar(avatar: ProfileAvatar): PlayerProfileUpdate {
  return avatar.kind === "custom"
    ? { avatarImage: avatar.src }
    : { avatarImage: null, character: avatar.id as CharacterTokenId };
}

function playerAvatarSrc(player: PlayerState, profileAvatar?: ProfileAvatar): string {
  if (profileAvatar) {
    return profileAvatar.src;
  }
  if (player.avatarImage) {
    return player.avatarImage;
  }
  const character = player.avatarCharacter ?? player.avatarHelper;
  if (character) {
    return characterTokenArt(character);
  }
  return scoreMarkerArtForSeat(player.seat);
}

function PlayerAvatarImage(props: { player: PlayerState; profileAvatar?: ProfileAvatar; soul?: boolean }) {
  const profileFlame = playerProfileFlame(props.player);
  return (
    <>
      {profileFlame ? <SoulMelterExAvatarFlames flame={profileFlame} /> : null}
      <img
        alt=""
        data-avatar-kind={props.profileAvatar?.kind ?? (props.player.avatarImage ? "custom" : "preset")}
        src={props.soul ? soulPortrait : playerAvatarSrc(props.player, props.profileAvatar)}
      />
      <WornPin id={props.player.profilePin} />
    </>
  );
}

function playerProfileFlame(
  player: Pick<PlayerState, "aiDifficulty" | "controller" | "profileFlame" | "soulMelterExFlames">,
): ProfileFlame | null {
  if (player.controller === "ai" && normalizeAiDifficulty(player.aiDifficulty) === "soul-melter-ex") return "mythic";
  return player.profileFlame ?? (player.soulMelterExFlames ? "mythic" : null);
}

// The artwork and all calibrated hit targets stay on the front plane.
// The back and four independent edge planes meet at z = -depth.
function GameTable(props: {
  busy: boolean;
  game: GameSnapshot;
  ingredientInteractionMode: IngredientInteractionMode;
  isMyTurn: boolean;
  perspectivePlayerUid: string | null;
  profileAvatar: ProfileAvatar;
  selectedMarketToken: IngredientToken | null;
  selectedToken: SelectedTokenView | null;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
  onAction: (action: GameAction) => Promise<void>;
}) {
  const canDraw = props.game.phase === "making" && props.isMyTurn && hasAvailableMarketPick(props.game);
  const duel = voidBattle(props.game);
  const spell = duel?.defending && !duel.beamExpired ? duel.magic?.spell : undefined;
  const roots = useSnareSlots(props.game);
  const grid = marketGrid(props.game, props.game.campaign?.crown?.buried);
  const threat = marketThreat(props.game);
  const [hoverChip,setHoverChip]=useState<string|null>(null);
  const preview=spell?.kind==="vortex" && spell.grid && !spell.pivot ? spell.grid : undefined;
  const pivot=preview && (hoverChip && preview.includes(hoverChip) ? hoverChip : props.selectedMarketToken?.id);
  const drag = useTokenPointerDrag();
  const ingredientDemand = useMemo(() => ingredientDemandByType(props.game), [props.game]);

  const startMarketDrag = (event: ReactPointerEvent<HTMLButtonElement>, token: Token) => {
    drag.startDrag(event, {
      enabled: canDraw && props.ingredientInteractionMode === "drag",
      onStart: () => { if (token.kind === "ingredient") void props.onAction({ type: "selectToken", source: "market", tokenId: token.id, toggle: false }); },
      onHover: token.kind === "ingredient" ? target => { void props.onAction({ type: "selectToken", source: "market", tokenId: token.id, toggle: false, target }); } : undefined,
      art: tokenArt(token),
      ingredientType: token.kind === "ingredient" ? token.type : undefined,
      tokenId: token.id,
      onDrop: (element, suppressNextClick) => {
        suppressNextClick();
        const conversionPlayerUid = element?.closest<HTMLElement>(".c5")?.dataset.conversionPlayerUid;
        if (
          conversionPlayerUid === activePlayer(props.game).uid &&
          token.kind === "ingredient" &&
          token.type !== "wild"
        ) {
          void props.onAction(
            props.game.gameMode === "classic"
              ? { type: "takeMarketToken", tokenId: token.id }
              : { type: "takeAndStageMarketToken", tokenId: token.id },
          );
          return;
        }
        const target = readIngredientDropTarget(element);
        if (target) {
          if (token.kind === "ingredient" && canTokenFillDropTarget(token, target)) {
            void props.onAction({
              type: "takeAndPlaceMarketToken",
              tokenId: token.id,
              playerUid: target.playerUid,
              recipeId: target.recipeId,
              slotId: target.slotId,
            });
          }
          return;
        }

        if (
          element?.closest<HTMLElement>(".cz, [data-classic-table-player-uid]")?.dataset.storagePlayerUid === activePlayer(props.game).uid ||
          element?.closest<HTMLElement>("[data-classic-table-player-uid]")?.dataset.classicTablePlayerUid === activePlayer(props.game).uid
        ) {
          void props.onAction({ type: "takeMarketToken", tokenId: token.id });
        }
      },
    });
  };

  return (
    <section className="ci ct" aria-label="Main board">
      {duel && !duel.beamExpired && <SpellNotice party={duel.party} spell={spell} defending={duel.defending} bonus={beamPicks(props.game)} />}
      <div className="c1c">
        {duel && <BoardDepth face="market" />}
        <ArtImage className="c2b" src={BOARD_ASSETS.mainFront} alt="Kirby's Sweets Party main board" eager decoding="sync" />
        {props.game.campaign?.crown?.arena==="grove" && <canvas className="grove-tips" aria-hidden="true" />}
        <ScoreTrack game={props.game} perspectivePlayerUid={props.perspectivePlayerUid} profileAvatar={props.profileAvatar} />
        <div className="c4" aria-label="Ingredients">
          {spell?.kind === "beam" && !spell.result && (
            <b className="beam-key" data-shield={!spell.grid} aria-hidden="true">{beamAction(spell)}</b>
          )}
          {roots?.released.map(({id, vine}) => {
            const slot = grid.indexOf(id);
            return slot >= 0 && (
              <span className="grove-released" key={id} style={boxStyle(targetBox(`market-${slot+1}`))} aria-hidden="true">
                <SnaredChip vine={vine} pull={0} cue={roots.cue} />
              </span>
            );
          })}
          {(roots?.tokens ?? props.game.market).map((token) => (
            <MarketToken
              busy={props.busy}
              bossTable={isBossParty(props.game) ? "party" : duel || props.game.campaign?.crown ? "endurance" : undefined}
              canDraw={canDraw}
              threat={threat?.marks.includes(token.id) ? threat.kind : undefined}
              preview={preview && pivot && pivot!==token.id ? inBlackHole(preview,pivot,token.id) ? "closes" : "open" : undefined}
              onPreview={preview ? setHoverChip : undefined}
              root={roots?.grips.get(token.id)}
              spell={spell && !spell.result && spell.targets.includes(token.id) ? spell : undefined}
              selected={props.selectedMarketToken?.id === token.id}
              key={token.id}
              token={token}
              demand={token.kind === "ingredient" ? ingredientDemand[token.type] : undefined}
              style={boxStyle(targetBox(`market-${grid.indexOf(token.id) + 1}`))}
              onPointerDown={(event) => startMarketDrag(event, token)}
              onTake={() => {
                if (drag.suppressClick.current) {
                  return;
                }
                if (token.kind === "helper") {
                  void props.onAction({ type: "takeMarketToken", tokenId: token.id });
                  return;
                }
                if (props.ingredientInteractionMode === "drag") {
                  void props.onAction({ type: "takeMarketToken", tokenId: token.id });
                  return;
                }
                props.onSelectedMarketTokenChange(props.selectedMarketToken?.id === token.id ? null : token.id);
              }}
            />
          ))}
        </div>
        <DragTokenPreview previewRef={drag.previewRef} token={drag.dragToken} />
      </div>
      {props.game.players.length <= 3 ? <SweetsDeck game={props.game} /> : null}
    </section>
  );
}

function SweetsDeck(props: { game: GameSnapshot }) {
  const count = props.game.recipeDeck.length;
  const remaining = count === 1 ? "1 sweet card remains" : `${count} sweet cards remain`;
  if (props.game.phase === "making" && props.game.campaign?.crown?.arena === "grove") {
    return <span className="visually-hidden">
      {remaining} on the stump.
    </span>;
  }
  return (
    <aside
      className={`sweets-deck ${count === 0 ? "is-empty" : ""}`}
      aria-label={`${remaining} in the deck.`}
    >
      <span className="sweets-deck__stack" data-card-source="sweet-deck" aria-hidden="true">
        {isVoidDuel(props.game)
          ? count > 0 && <BoardDepth face="deck" count={count} />
          : <><i /><i /></>}
        <img src={DECK_ART.sweetBack} alt="" />
      </span>
      {count ? <span className="sweets-deck__count">{count} Left</span> : null}
      {props.game.phase === "making" && <DropPouch game={props.game}
        setting={isVoidDuel(props.game) ? "void" : props.game.campaign?.crown?.arena === "summit" ? "summit" : "table"} />}
    </aside>
  );
}

function beamAction(spell: Spell) {
  return spell.grid ? "Avoid" : "Take first";
}

function MarketToken(props: {
  bossTable?: "party" | "endurance";
  busy: boolean;
  canDraw: boolean;
  spell?: Spell;
  threat?: CrownAttack;
  preview?: "open" | "closes";
  onPreview?: (id:string|null)=>void;
  root?: SnareGrip;
  selected: boolean;
  token: Token;
  demand?: { normal: number; red: number };
  style: CSSProperties;
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onTake: () => void;
}) {
  const helper = props.token.kind === "helper" ? HELPERS[props.token.helper] : null;
  const helperInfo = props.bossTable && props.token.kind === "helper"
    ? campaignHelperHint(props.token.helper, props.bossTable === "party")
    : helper?.hover;
  const sinking = !!props.root && props.root.pull >= 0;
  const [showHelperInfo, setShowHelperInfo] = useState(false);
  const beam = props.spell?.kind === "beam" ? beamAction(props.spell) : undefined;
  const mark = props.preview ? (props.preview==="open" ? "Stays open" : "Closes in the black hole")
    : props.threat==="hammer" ? props.bossTable==="party" ? "Hammer feast ingredient. Use on your board or Meta Knight’s"
      : "Hammer slam target. Take either marked chip by pick 2"
    : props.threat==="raid" ? "Waddle Dee raid target. Take by pick 2"
    : props.spell ? spellName[props.spell.kind] + ". " + spellHint(props.spell)
    : props.threat ? attackNames[props.threat] + " target" : "";

  return (
    <>
      <button
        aria-describedby={helper && showHelperInfo ? `helper-tip-${props.token.id}` : undefined}
        aria-pressed={props.selected}
        className={`token-button c22 ${tokenClassName(props.token)} ${props.selected ? "is-click-place-selected" : ""}`}
        aria-hidden={sinking || undefined}
        data-learning-token-id={sinking ? undefined : props.token.id}
        data-learning-token-source={sinking ? undefined : "market"}
        data-fold-preview={props.preview}
        data-void-target={props.spell?.kind}
        data-crown-mark={props.threat}
        aria-label={mark ? describeToken(props.token) + ". " + mark : undefined}
        type="button"
        disabled={sinking || props.busy || !props.canDraw}
        onBlur={() => {setShowHelperInfo(false);props.onPreview?.(null)}}
        onClick={props.onTake}
        onContextMenu={(event) => event.preventDefault()}
        onFocus={() => {if(helper)setShowHelperInfo(true);props.onPreview?.(props.token.id)}}
        onPointerDown={props.onPointerDown}
        onPointerEnter={() => {if(helper)setShowHelperInfo(true);props.onPreview?.(props.token.id)}}
        onPointerLeave={() => {setShowHelperInfo(false);props.onPreview?.(null)}}
        title={[helperInfo ?? describeToken(props.token),mark].filter(Boolean).join(" · ")}
        style={props.style}
      >
        {props.root
          ? <SnaredChip src={tokenArt(props.token)} {...props.root} />
          : <img src={tokenArt(props.token)} alt="" />}
        <span>{describeToken(props.token)}</span>
        {beam ? <b className="beam-tag" data-shield={!props.spell?.grid} aria-hidden="true">{beam}</b>
          : props.spell && <SpellIcon kind={props.spell.kind} target />}
        
        {!sinking && props.token.kind === "ingredient" && props.demand && (props.demand.red > 0 || props.demand.normal > 0) ? (
          <span
            className="market-token-demand"
            aria-label={`${props.demand.red} red and ${props.demand.normal} normal open requirements`}
          >
            {props.demand.red > 0 ? <b className="is-red" title="Red requirements">{props.demand.red}</b> : null}
            {props.demand.normal > 0 ? <b className="is-normal" title="Normal requirements">{props.demand.normal}</b> : null}
          </span>
        ) : null}
      </button>
      {helper && showHelperInfo
        ? createPortal(
            <div className="helper-hover-banner" id={`helper-tip-${props.token.id}`} role="tooltip">
              <strong>{helper.label}</strong>
              <span>{helperInfo}</span>
            </div>,
            document.querySelector(props.bossTable
              ? ".cottage-app[data-void],.cottage-app[data-crown] .c1u"
              : ".cottage-app[data-story-table] .phase-making") ?? document.body,
          )
        : null}
    </>
  );
}

function ingredientDemandByType(game: GameSnapshot): Record<IngredientType, { normal: number; red: number }> {
  const demand = Object.fromEntries(
    Object.keys(INGREDIENTS).map((type) => [type, { normal: 0, red: 0 }]),
  ) as Record<IngredientType, { normal: number; red: number }>;

  for (const { recipe, slot } of openPlacementTargets(game)) {
    const category = isRedRequirement(recipe, slot.type) ? "red" : "normal";
    demand[slot.type][category] += 1;
    demand.wild[category] += 1;
  }

  return demand;
}

function RecipeShelf(props: {
  busy: boolean;
  cheatMode: boolean;
  game: GameSnapshot;
  ingredientInteractionMode: IngredientInteractionMode;
  isMyTurn: boolean;
  perspectivePlayerUid: string | null;
  profileAvatar: ProfileAvatar;
  selectedMarketToken: IngredientToken | null;
  selectedToken: SelectedTokenView | null;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
  onAction: (action: GameAction) => Promise<void>;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
}) {
  const perspective = resolvePerspectivePlayer(props.game, props.perspectivePlayerUid) ?? activePlayer(props.game);
  const otherPlayers = listOpponentsInSeatOrder(props.game, perspective.uid);
  const leftCard = playerTargetBox("recipe-1", perspective.seat, perspective.boardColor);
  const rightCard = playerTargetBox("recipe-2", perspective.seat, perspective.boardColor);
  const recipeCenter = (leftCard.y + leftCard.height / 2 + rightCard.y + rightCard.height / 2) / 2;
  const [inspectedPlayerUid, setInspectedPlayerUid] = useState<string | null>(null);
  const inspectedPlayer = otherPlayers.find((player) => player.uid === inspectedPlayerUid) ?? null;
  const closeOpponentBoardViewer = useCallback(() => setInspectedPlayerUid(null), []);
  const canEnd = props.game.phase === "making" && props.isMyTurn && canEndMakingTurn(props.game);
  // Roots or Black Hole can leave no legal market pick on a full tray.
  // The same server-validated pass the AI uses must be available here.
  const blocked = !canEnd && props.isMyTurn && isBossParty(props.game) && canPassBlockedTurn(props.game);
  const fanGuideRef = useRef<SVGSVGElement | null>(null);
  const seatOrder = otherPlayers.map(player => player.uid).join(",");
  useLayoutEffect(() => {
    const stage = fanGuideRef.current?.closest<HTMLElement>(".cp");
    if (stage && otherPlayers.length >= 3) return observeOpponentArc(stage);
  }, [seatOrder, otherPlayers.length, props.game.phase, canEnd, blocked]);

  return (
    <section className="recipe-shelf" aria-label="Player kitchens">
      {otherPlayers.length >= 3 && (
        <svg ref={fanGuideRef} className="opponent-fan-debug-guide" aria-hidden="true">
          <path className="opponent-fan-debug-curve" />
          {otherPlayers.map(player => <circle key={player.uid} className="opponent-fan-debug-anchor" r="2" />)}
        </svg>
      )}
      <div className="cu" style={{ "--recipe-center": `${recipeCenter}%` } as CSSProperties}>
        <PlayerKitchenBoard
          busy={props.busy}
          cheatMode={props.cheatMode}
          game={props.game}
          ingredientInteractionMode={props.ingredientInteractionMode}
          isMyTurn={props.isMyTurn}
          displayRole="self"
          player={perspective}
          profileAvatar={props.profileAvatar}
          turnButton={canEnd || blocked ? (
            <button
              aria-label={blocked ? "Pass this blocked turn" : "End turn"}
              className="local-end-turn-button"
              data-learning-action={blocked ? "pass" : "end"}
              type="button"
              disabled={props.busy || !props.isMyTurn}
              onClick={() => void props.onAction({ type: blocked ? "passBlockedTurn" : "endTurn" })}
            >
              {blocked ? "Pass" : "End"}
            </button>
          ) : null}
          seatIndex={perspective.seat}
          selectedToken={props.selectedToken}
          selectedMarketToken={props.selectedMarketToken}
          onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
          onAction={props.onAction}
          onCheatAction={props.onCheatAction}
        />
        {props.game.players.length >= 4 ? <SweetsDeck game={props.game} /> : null}
      </div>
      <div className={`c15 adaptive-opponents opponent-count-${otherPlayers.length}`}>
        <div className="adaptive-opponent-track">
          {otherPlayers.map((player, playerIndex) => (
            <div
              className={`opponent-board-position adaptive-opponent-position adaptive-opponent-${playerIndex} ${activePlayer(props.game).uid === player.uid ? "is-active-opponent" : ""}`}
              key={player.uid}
            >
              <PlayerKitchenBoard
                busy={props.busy}
                cheatMode={props.cheatMode}
                displayRole="focused"
                game={props.game}
                ingredientInteractionMode={props.ingredientInteractionMode}
                isMyTurn={props.isMyTurn}
                player={player}
                seatIndex={player.seat}
                selectedToken={props.selectedToken}
                selectedMarketToken={props.selectedMarketToken}
                onInspect={() => setInspectedPlayerUid(player.uid)}
                onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
                onAction={props.onAction}
                onCheatAction={props.onCheatAction}
              />
            </div>
          ))}
        </div>
      </div>
      {inspectedPlayer ? (
        <OpponentBoardViewer
          game={props.game}
          ingredientInteractionMode={props.ingredientInteractionMode}
          player={inspectedPlayer}
          selectedMarketToken={props.selectedMarketToken}
          selectedToken={props.selectedToken}
          onAction={props.onAction}
          onCheatAction={props.onCheatAction}
          onClose={closeOpponentBoardViewer}
          onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
        />
      ) : null}
    </section>
  );
}

function OpponentBoardViewer(props: {
  game: GameSnapshot;
  ingredientInteractionMode: IngredientInteractionMode;
  player: PlayerState;
  selectedMarketToken: IngredientToken | null;
  selectedToken: SelectedTokenView | null;
  onAction: (action: GameAction) => Promise<void>;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
  onClose: () => void;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
}) {
  const dialogRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        props.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => previouslyFocused?.focus());
    };
  }, [props.onClose]);

  return createPortal(
    <div
      className="opponent-board-viewer"
      onPointerDown={(event) => {
        if (!(event.target instanceof Element) || !event.target.closest(".opponent-board-viewer-board")) {
          props.onClose();
        }
      }}
    >
      <section
        aria-label={`${props.player.displayName}'s enlarged board`}
        aria-modal="true"
        className="opponent-board-viewer-stage"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="opponent-board-viewer-board">
          <PlayerKitchenBoard
            busy
            cheatMode={false}
            displayRole="focused"
            game={props.game}
            ingredientInteractionMode={props.ingredientInteractionMode}
            isMyTurn={false}
            player={props.player}
            seatIndex={props.player.seat}
            selectedToken={props.selectedToken}
            selectedMarketToken={props.selectedMarketToken}
            onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
            onAction={props.onAction}
            onCheatAction={props.onCheatAction}
          />
        </div>
        <p className="opponent-board-viewer-hint">Click outside the board to return</p>
      </section>
    </div>,
    document.body,
  );
}

// Lay out at the destination, then animate from the old box in local percentages.
// This also works on scaled and rotated boards without measuring the screen.
function recipeSwapStyle(index: number, swapping: boolean, boxAt: (slot: number) => CalibrationBox): CSSProperties {
  const to = boxAt(index);
  if (!swapping) return boxStyle(to);
  const from = boxAt(1 - index);
  return {
    ...boxStyle(to),
    "--swap-x": `${100 * (from.x - to.x + (from.width - to.width) / 2) / to.width}%`,
    "--swap-y": `${100 * (from.y - to.y + (from.height - to.height) / 2) / to.height}%`,
    "--swap-scale": `${from.width / to.width} ${from.height / to.height}`,
  } as CSSProperties;
}

function PlayerKitchenBoard(props: {
  busy: boolean;
  cheatMode: boolean;
  displayRole: "self" | "focused" | "satellite";
  game: GameSnapshot;
  ingredientInteractionMode: IngredientInteractionMode;
  isMyTurn: boolean;
  player: PlayerState;
  profileAvatar?: ProfileAvatar;
  turnButton?: ReactNode;
  seatIndex: number;
  selectedMarketToken: IngredientToken | null;
  selectedToken: SelectedTokenView | null;
  onInspect?: () => void;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
  onAction: (action: GameAction) => Promise<void>;
  onCheatAction: (action: GameAction, undo?: PendingCheatUndo | null) => Promise<void>;
}) {
  const isActivePlayerBoard = activePlayer(props.game).uid === props.player.uid;
  const isClassic = props.game.gameMode === "classic";
  const stagedTokens = props.game.conversionTokenIds
    .map(
      (tokenId) =>
        props.player.reserve.find((token) => token.id === tokenId) ??
        props.game.turnHand.find((token) => token.id === tokenId),
    )
    .filter((token): token is IngredientToken => Boolean(token));
  const canConvert =
    props.game.phase === "making" &&
    isActivePlayerBoard &&
    (isClassic ? props.player.reserve.length === 3 : stagedTokens.length === 3) &&
    (isClassic ? props.player.reserve : stagedTokens).every((token) => token.type !== "wild");
  const counts = countRecipesByColor(props.player.completedRecipes);
  const isCurrent = activePlayer(props.game).uid === props.player.uid;
  const profileBadgeClassName = props.profileAvatar ? "player-profile-badge" : "";
  const drag = useTokenPointerDrag();
  const recipeDrag = useTokenPointerDrag();
  const presentation = useContext(RoomPresentationContext);
  const recipeDisplayOrder = presentation?.room.recipeOrders?.[props.player.uid] ?? [];
  const setRecipeDisplayOrder = (recipeIds: string[]) => { void props.onAction({ type: "arrangeRecipes", playerUid: props.player.uid, recipeIds }); };
  const [isRecipeSwapAnimating, setRecipeSwapAnimating] = useState(false);
  const canUseStorage = props.game.phase === "making" && props.isMyTurn && isActivePlayerBoard && !props.busy;
  const selectedReserveToken = props.selectedToken?.source === "reserve" ? props.selectedToken.token : null;
  const selectedConversionToken =
    !isClassic &&
    canUseStorage &&
    selectedReserveToken &&
    selectedReserveToken.type !== "wild" &&
    props.player.reserve.some((token) => token.id === selectedReserveToken.id) &&
    !props.game.conversionTokenIds.includes(selectedReserveToken.id) &&
    props.game.conversionTokenIds.length < 3
      ? selectedReserveToken
      : null;
  const selectedMarketConversionToken =
    !isClassic &&
    canUseStorage &&
    props.ingredientInteractionMode === "place" &&
    props.selectedMarketToken?.type !== "wild" &&
    props.game.conversionTokenIds.length < 3
      ? props.selectedMarketToken
      : null;
  const canDropCheatRecipe = props.cheatMode && !props.busy;
  const displayedRecipes = recipeDisplaySlots(props.player, recipeDisplayOrder);
  const leftId = displayedRecipes[0]?.instanceId;
  const rightId = displayedRecipes[1]?.instanceId;
  const previousPair = useRef({ leftId, rightId });
  useLayoutEffect(() => {
    const previous = previousPair.current;
    previousPair.current = { leftId, rightId };
    setRecipeSwapAnimating(Boolean(
      leftId && rightId && previous.leftId === rightId && previous.rightId === leftId &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ));
  }, [leftId, rightId]);

  const startTokenDrag = (event: ReactPointerEvent<HTMLButtonElement>, token: IngredientToken) => {
    drag.startDrag(event, {
      enabled: canUseStorage && props.ingredientInteractionMode === "drag",
      onStart: () => { void props.onAction({ type: "selectToken", source: "reserve", tokenId: token.id, toggle: false }); },
      onHover: target => { void props.onAction({ type: "selectToken", source: "reserve", tokenId: token.id, toggle: false, target }); },
      immediate: true,
      art: ingredientArt(token.type),
      ingredientType: token.type,
      tokenId: token.id,
      onDrop: (element, suppressNextClick) => {
        const conversionPlayerUid = element?.closest<HTMLElement>(".c5")?.dataset.conversionPlayerUid;
        if (!isClassic && token.type !== "wild" && conversionPlayerUid === activePlayer(props.game).uid && !props.game.conversionTokenIds.includes(token.id) && props.game.conversionTokenIds.length < 3) {
          suppressNextClick();
          void props.onAction({ type: "stageConversionToken", tokenId: token.id });
          return;
        }
        const target = readIngredientDropTarget(element);
        if (!target || !canTokenFillDropTarget(token, target)) {
          return;
        }
        suppressNextClick();
        void props.onAction({ type: "placeToken", source: "reserve", tokenId: token.id, playerUid: target.playerUid, recipeId: target.recipeId, slotId: target.slotId });
      },
    });
  };

  const addDraggedRecipe = (dataTransfer: DataTransfer, slotIndex: number | null) => {
    const recipeId = readCheatRecipeDrag(dataTransfer);
    const definition = RECIPE_LIBRARY.find((recipe) => recipe.id === recipeId);
    if (!definition || !canDropCheatRecipe || (slotIndex === null && props.player.activeRecipes.length >= CHEAT_MAX_ACTIVE_RECIPES)) {
      return;
    }
    const instanceId = makeCheatRecipeInstanceId();
    if (slotIndex !== null) {
      void props.onCheatAction({
        type: "cheatReplaceRecipe",
        playerUid: props.player.uid,
        recipeId: definition.id,
        slotIndex,
        instanceId,
      });
      return;
    }
    void props.onCheatAction(
      { type: "cheatAddRecipe", playerUid: props.player.uid, recipeId: definition.id, instanceId },
      {
        label: `Undo ${definition.name}`,
        action: { type: "cheatRemoveRecipe", playerUid: props.player.uid, recipeId: instanceId },
      },
    );
  };

  const startRecipeRemovalDrag = (event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>, recipe: RecipeCard, slotIndex: number) => {
    recipeDrag.startDrag(event, {
      enabled: props.cheatMode && !props.busy,
      immediate: true,
      art: recipeArt(recipe),
      tokenId: recipe.instanceId,
      onDrop: (element, suppressNextClick) => {
        if (!element?.closest(".cheat-remove-zone")) {
          return;
        }
        const canUndo = recipe.slots.every((slot) => !slot.filled);
        suppressNextClick();
        void props.onCheatAction(
          { type: "cheatRemoveRecipe", playerUid: props.player.uid, recipeId: recipe.instanceId },
          canUndo
            ? {
                label: `Undo remove ${recipe.name}`,
                action: {
                  type: "cheatRestoreRecipe",
                  playerUid: props.player.uid,
                  recipe: cloneRecipe(recipe),
                  slotIndex,
                },
              }
            : null,
        );
      },
    });
  };

  const swapDisplayedRecipes = () => {
    if (leftId && rightId && !isRecipeSwapAnimating) setRecipeDisplayOrder([rightId, leftId]);
  };
  const inVoid = isVoidDuel(props.game);
  const pending = inVoid && props.player.seat === 1 ? pendingThorns(props.game) : 0;
  const fight = props.game.campaign?.crown;
  const liberated = fight && !isBossParty(props.game) && freed(fight, props.player.seat);
  const boardHeading = (
    <div
      className="cd"
      title={`${props.player.displayName}: ${formatCount(props.player.score, "point")}, ${props.player.completedRecipes.length} served. Pink ${counts.pink}, Blue ${counts.blue}, Yellow ${counts.yellow}, Brown ${counts.brown}.`}
    >
      <span className={profileBadgeClassName}>
        <PlayerAvatarImage player={props.player} profileAvatar={props.profileAvatar}
          soul={isVoidDuel(props.game) && props.player.controller === "ai"} />
      </span>
      <span className="player-board-identity">
        <FittedPlayerName name={props.player.displayName} />
        {props.turnButton}
        <span className="player-board-score">
          <span className="score-star" aria-hidden="true" />
          <CheatScoreEditor
            disabled={props.busy}
            enabled={props.cheatMode}
            score={props.player.score}
            onCommit={(score) =>
              void props.onCheatAction(
                { type: "cheatSetScore", playerUid: props.player.uid, score },
                {
                  label: `Undo ${props.player.displayName} score`,
                  action: { type: "cheatSetScore", playerUid: props.player.uid, score: props.player.score },
                },
              )
            }
          />
          <small>pts</small>
          {pending > 0 && <b className="thorn-pending" role="status" title="Magolor gets these points at the end of your turn. Return a thorn chip to reduce them.">+{pending} pending</b>}
        </span>
      </span>
    </div>
  );

  return (
    <article className={`cm board-role-${props.displayRole} ${isCurrent ? "is-current-board" : "c1x"}`}
      data-crown-seat={fight ? props.player.seat : undefined} data-freed={liberated || undefined}
      data-aim={!isBossParty(props.game) && fight?.focus===props.player.seat || undefined}>
      {inVoid && boardHeading}
      <div
        className={`ch ${props.cheatMode ? "is-cheat-board" : ""} ${canDropCheatRecipe ? "can-drop-cheat-recipe" : ""}`}
        data-cheat-player-uid={props.player.uid}
        onDragOver={(event) => {
          if (canDropCheatRecipe && readCheatRecipeDrag(event.dataTransfer)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(event) => {
          if (!readCheatRecipeDrag(event.dataTransfer)) {
            return;
          }
          event.preventDefault();
          const target = readRecipeBoardDropTarget(event.target as Element);
          addDraggedRecipe(event.dataTransfer, target?.slotIndex ?? null);
        }}
      >
        {inVoid && <BoardDepth face={props.player.controller==="ai" ? "rival" : "player"} />}
        <ArtImage className="c1p" src={playerBoardArtForSeat(props.seatIndex, props.player.boardColor)} alt={`${props.player.displayName} player board`} eager decoding="sync" />
        {fight?.arena==="grove" && <>
          <canvas className="grove-under-cards" aria-hidden="true" />
          <canvas className="grove-tips" aria-hidden="true" />
        </>}
        {liberated ? <div className="crown-rescued"><span>Shard broken</span><strong>{props.player.displayName} is free</strong></div>
         : props.onInspect ? (
          <button
            aria-label={`Enlarge ${props.player.displayName}'s board`}
            className="opponent-board-inspection-trigger"
            data-sfx="card"
            title={`Enlarge ${props.player.displayName}'s board`}
            type="button"
            onClick={props.onInspect}
          />
        ) : null}
        {!inVoid && boardHeading}
        <div
          className={`c11 ${isRecipeSwapAnimating ? "is-swapping" : ""}`}
          onAnimationEnd={(event) => {
            if (event.animationName === "recipe-swap-travel") setRecipeSwapAnimating(false);
          }}
        >
          {displayedRecipes.map((recipe, index) => recipe && (
            <RecipeCardView
              busy={props.busy}
              cheatMode={props.cheatMode}
              game={props.game}
              isMyTurn={props.isMyTurn}
              key={recipe.instanceId}
              player={props.player}
              recipe={recipe}
              selectedMarketToken={props.selectedMarketToken}
              selectedToken={props.selectedToken}
              slotIndex={index}
              style={recipeSwapStyle(index, isRecipeSwapAnimating, slot =>
                playerTargetBox(`recipe-${slot + 1}`, props.seatIndex, props.player.boardColor))}
              onAction={props.onAction}
              onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
              onCheatPointerDown={(event) => startRecipeRemovalDrag(event, recipe, index)}
            />
          ))}
        </div>
        {props.displayRole === "self" && displayedRecipes[0] && displayedRecipes[1] ? (
          <button
            aria-label={`Swap ${recipeDisplayName(displayedRecipes[0])} and ${recipeDisplayName(displayedRecipes[1])}`}
            className={`recipe-swap-control ${isRecipeSwapAnimating ? "is-swapping" : ""}`}
            data-sfx="card"
            disabled={isRecipeSwapAnimating}
            title="Swap the two sweets"
            type="button"
            onClick={swapDisplayedRecipes}
          >
            <svg aria-hidden="true" viewBox="0 0 40 24">
              <path d="M5 16C11 5 29 5 35 16" />
              <path d="M4.5 10 5 16 11 15.5M29 15.5 35 16 35.5 10" />
            </svg>
          </button>
        ) : null}
        {isClassic ? (
          <ClassicRecipeColumns
            busy={props.busy}
            game={props.game}
            isMyTurn={props.isMyTurn}
            player={props.player}
            recipes={displayedRecipes}
            seatIndex={props.seatIndex}
            boardColor={props.player.boardColor}
            selectedMarketToken={props.selectedMarketToken}
            selectedToken={props.selectedToken}
            swapping={isRecipeSwapAnimating}
            onAction={props.onAction}
            onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
          />
        ) : null}
        {!isClassic ? <div className="cz" aria-label={`${props.player.displayName} storage`} data-storage-player-uid={props.player.uid}>
          {Array.from({ length: storageLimitForGame(props.game) }).map((_, index) => {
            const token = props.player.reserve[index];
            const isStagedForConversion = Boolean(token && props.game.conversionTokenIds.includes(token.id));
            return (
              <div className="cv" key={index} style={boxStyle(playerTargetBox(`reserve-${index + 1}`, props.seatIndex, props.player.boardColor))}>
                {token ? (
                  <button
                    aria-pressed={props.selectedToken?.source === "reserve" && props.selectedToken.token.id === token.id}
                    className={`c6 ${props.selectedToken?.source === "reserve" && props.selectedToken.token.id === token.id ? "c0" : ""} ${drag.dragToken?.tokenId === token.id ? "c25" : ""} ${isStagedForConversion ? "is-conversion-staged" : ""}`}
                    data-learning-token-id={token.id}
                    data-learning-token-source="reserve"
                    type="button"
                    disabled={props.busy || !props.isMyTurn || !isActivePlayerBoard || isStagedForConversion}
                    onClick={() => {
                      if (drag.suppressClick.current) {
                        return;
                      }
                      if (props.ingredientInteractionMode === "place") {
                        void props.onAction({ type: "selectToken", source: "reserve", tokenId: token.id });
                      }
                    }}
                    onPointerDown={(event) => startTokenDrag(event, token)}
                  >
                    <img key={token.id} data-drop-id={token.type === "wild" ? token.id : undefined}
                      src={ingredientArt(token.type)} alt={INGREDIENTS[token.type].label} />
                  </button>
                ) : props.selectedMarketToken && canUseStorage && props.ingredientInteractionMode === "place" ? (
                  <button
                    aria-label={`Place ${INGREDIENTS[props.selectedMarketToken.type].label} in storage`}
                    className="storage-place-target"
                    type="button"
                    onClick={() => {
                      const tokenId = props.selectedMarketToken?.id;
                      if (!tokenId) {
                        return;
                      }
                      void props.onAction({ type: "takeMarketToken", tokenId });
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </div> : null}
        <div
          className={`c5 ${isClassic ? "classic-table" : ""} ${canConvert ? "c26" : ""}`}
          style={boxStyle(playerTargetBox("convert", props.seatIndex, props.player.boardColor))}
          aria-label={isClassic ? `${props.player.displayName} Table` : "Universal drop conversion area"}
          data-conversion-player-uid={props.player.uid}
          data-conversion-drop-target="true"
          data-learning-action={isClassic ? "store" : undefined}
          data-classic-table-player-uid={isClassic ? props.player.uid : undefined}
          title={isClassic ? "Classic Table holds up to 3 ingredients" : "Place 3 ingredients here from the main board or storage, then click the printed Universal Drop"}
        >
          {isClassic
            ? Array.from({ length: 3 }).map((_, index) => {
                const token = props.player.reserve[index];
                const selectedHandToken = props.selectedToken?.source === "hand" ? props.selectedToken.token : null;
                const canStoreSelectedHand = Boolean(!token && canUseStorage && selectedHandToken);
                const canStoreSelectedMarket = Boolean(!token && canUseStorage && props.selectedMarketToken && props.ingredientInteractionMode === "place");
                const canUseStoredToken = canUseStorage && props.game.turnHand.length === 0;
                const raided = token && fight?.move?.kind==="raid" && !fight.move.result && fight.move.type
                  && fight.move.marks.includes(token.id);
                return (
                  <button
                    aria-label={token ? `${describeToken(token)} on the Table${raided ? ". Raid target. Use by pick 2" : ""}` : "Empty Table space"}
                    aria-pressed={Boolean(token && props.selectedToken?.source === "reserve" && props.selectedToken.token.id === token.id)}
                    className={`conversion-slot classic-table-slot ${token ? "is-filled" : "is-empty"} ${token && props.selectedToken?.source === "reserve" && props.selectedToken.token.id === token.id ? "is-selected" : ""}`}
                    data-learning-token-id={token?.id}
                    data-learning-token-source={token ? "reserve" : undefined}
                    data-crown-mark={raided ? "raid" : undefined}
                    key={index}
                    type="button"
                    disabled={props.busy || !props.isMyTurn || !isActivePlayerBoard || (token ? !canUseStoredToken : !canStoreSelectedHand && !canStoreSelectedMarket)}
                    onClick={() => {
                      if (drag.suppressClick.current) {
                        return;
                      }
                      if (token) {
                        void props.onAction({ type: "selectToken", source: "reserve", tokenId: token.id });
                      } else if (selectedHandToken) {
                        void props.onAction({ type: "storeSelected" });
                      } else if (props.selectedMarketToken) {
                        const tokenId = props.selectedMarketToken.id;
                        void props.onAction({ type: "takeMarketToken", tokenId });
                      }
                    }}
                    onPointerDown={token ? (event) => startTokenDrag(event, token) : undefined}
                  >
                    {token ? <img key={token.id} data-drop-id={token.type === "wild" ? token.id : undefined}
                      src={ingredientArt(token.type)} alt="" /> : null}
                  </button>
                );
              })
            : Array.from({ length: 3 }).map((_, index) => (
                <button
                  className={`conversion-slot ${stagedTokens[index] ? "is-filled" : "is-empty"} ${stagedTokens[index] && props.game.turnHand.some((token) => token.id === stagedTokens[index].id) ? "is-turn-staged" : ""}`}
                  data-learning-token-id={stagedTokens[index]?.id}
                  data-learning-token-source={stagedTokens[index] && props.game.turnHand.some((token) => token.id === stagedTokens[index].id) ? "hand" : "reserve"}
                  key={index}
                  type="button"
                  disabled={props.busy || !props.isMyTurn || !isActivePlayerBoard || (!stagedTokens[index] && !selectedConversionToken && !selectedMarketConversionToken)}
                  aria-label={stagedTokens[index] ? `Move ${INGREDIENTS[stagedTokens[index].type].label} to storage` : selectedMarketConversionToken ? `Move ${INGREDIENTS[selectedMarketConversionToken.type].label} from the main board into the exchange area` : "Place selected ingredient here"}
                  onClick={() => {
                    const token = stagedTokens[index];
                    if (token) {
                      void props.onAction({ type: "unstageConversionToken", tokenId: token.id });
                    } else if (selectedMarketConversionToken) {
                      void props.onAction({ type: "takeAndStageMarketToken", tokenId: selectedMarketConversionToken.id });
                    } else if (selectedConversionToken) {
                      void props.onAction({ type: "stageConversionToken", tokenId: selectedConversionToken.id });
                    }
                  }}
                >
                  {stagedTokens[index] ? <img src={ingredientArt(stagedTokens[index].type)} alt="" /> : null}
                </button>
              ))}
        </div>
        <button
          aria-label="Collect Universal Drop"
          className={`conversion-collect ${canConvert ? "is-ready" : ""}`}
          data-learning-action="convert"
          style={boxStyle(playerTargetBox("udrop", props.seatIndex, props.player.boardColor))}
          type="button"
          disabled={props.busy || !props.isMyTurn || !canConvert}
          title={canConvert ? "Collect the Universal Drop into storage" : isClassic ? "Fill the 3 Table spaces with ordinary ingredients first" : "Place 3 ingredients from the main board or storage in the circles first"}
          onClick={() => void props.onAction({ type: "convertReserve" })}
        />
        <ReadyCollectCue
          ready={canConvert && props.isMyTurn}
          style={boxStyle(playerTargetBox("udrop", props.seatIndex, props.player.boardColor))}
        />
        {isClassic && isActivePlayerBoard && (props.game.turnHand[0]?.type === "wild" || (!inVoid && props.game.players.length < 4)) && (
          <ClassicIngredient game={props.game} />
        )}
        <DragTokenPreview previewRef={drag.previewRef} token={drag.dragToken} />
        <DragTokenPreview previewRef={recipeDrag.previewRef} token={recipeDrag.dragToken} />
      </div>
      <CompletedSweetsStrip
        displayRole={props.displayRole}
        ownerName={props.player.displayName}
        recipes={props.player.completedRecipes}
      />
    </article>
  );
}

function FittedPlayerName(props: { name: string }) {
  const nameRef = useRef<HTMLElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const name = nameRef.current;
    const text = textRef.current;
    if (!name || !text) {
      return;
    }

    const fitName = () => {
      name.style.removeProperty("font-size");
      const availableWidth = name.clientWidth;
      const naturalWidth = text.scrollWidth;
      if (availableWidth <= 0 || naturalWidth <= availableWidth) {
        return;
      }

      const naturalSize = Number.parseFloat(window.getComputedStyle(name).fontSize);
      const fittedSize = naturalSize * (availableWidth - 1) / naturalWidth;
      name.style.fontSize = `${Math.max(11, fittedSize)}px`;
    };

    fitName();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fitName);
    resizeObserver?.observe(name);
    document.fonts?.ready.then(fitName).catch(() => undefined);

    return () => resizeObserver?.disconnect();
  }, [props.name]);

  return (
    <strong className="player-board-name" ref={nameRef} title={props.name}>
      <span ref={textRef}>{props.name}</span>
    </strong>
  );
}

function DragTokenPreview(props: { previewRef: RefObject<HTMLDivElement | null>; token: FloatingDragToken | null }) {
  return props.token
    ? createPortal(
        <div ref={props.previewRef} className="cw" style={{ left: props.token.x, top: props.token.y, "--drag-token-size": `${props.token.size}px` } as CSSProperties}>
          <img src={props.token.art} alt="" />
        </div>,
        document.body,
      )
    : null;
}

function SharedDropHighlight() {
  const context = useContext(RoomPresentationContext), room = context?.room;
  const target = room && selectedRoomIngredient(room) ? room.selection?.target : null;
  useLayoutEffect(() => {
    if (!target) return;
    const selector = `[data-player-uid="${CSS.escape(target.playerUid)}"][data-recipe-id="${CSS.escape(target.recipeId)}"][data-slot-id="${CSS.escape(target.slotId)}"]`;
    const elements = document.querySelectorAll(selector);
    elements.forEach(element => element.classList.add("is-live-drop-target"));
    return () => elements.forEach(element => element.classList.remove("is-live-drop-target"));
  }, [target?.playerUid, target?.recipeId, target?.slotId, room?.game]);
  return null;
}

function readIngredientDropTarget(element: Element | null): IngredientDropTarget | null {
  const { playerUid, recipeId, slotId, slotType } =
    element?.closest<HTMLElement>("[data-ingredient-drop-target='true']")?.dataset ?? {};
  return playerUid && recipeId && slotId && slotType ? { playerUid, recipeId, slotId, slotType: slotType as IngredientType } : null;
}

function canTokenFillDropTarget(token: IngredientToken, target: IngredientDropTarget): boolean {
  return canTokenFillSlot(token, { type: target.slotType });
}

function ClassicRecipeColumns(props: {
  boardColor?: BoardColor;
  busy: boolean;
  game: GameSnapshot;
  isMyTurn: boolean;
  player: PlayerState;
  recipes: readonly (RecipeCard | null)[];
  seatIndex: number;
  selectedMarketToken: IngredientToken | null;
  selectedToken: SelectedTokenView | null;
  swapping: boolean;
  onAction: (action: GameAction) => Promise<void>;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
}) {
  const selectedIngredient = props.selectedMarketToken ?? props.selectedToken?.token ?? null;
  const canUseColumns =
    !props.busy &&
    props.isMyTurn &&
    props.game.phase === "making" &&
    activePlayer(props.game).uid === props.player.uid;

  const attack = props.game.campaign?.crown?.move;
  const appleSlot = attack?.kind==="apple" && !attack.result ? attack.slot : undefined;
  const raidSlot = attack?.kind==="raid" && !attack.result ? attack.slot : undefined;
  return (
    <div className={`classic-recipe-columns ${props.swapping ? "is-swapping" : ""}`} aria-label={`${props.player.displayName} recipe ingredient columns`}>
      {props.recipes.flatMap((recipe, recipeIndex) => {
        if (!recipe) return [];
        const groups = groupRecipeSlots(recipe.slots);
        return groups.flatMap((group, groupIndex) => {
          const targetSlot = selectedIngredient
            ? group.openSlots.find((slot) => canTokenFillSlot(selectedIngredient, slot)) ?? null
            : null;
          const canPlace = Boolean(canUseColumns && targetSlot);
          const dropSlot = group.openSlots[0] ?? null;
          const columnTarget = dropSlot ? (
            <button
              aria-disabled={!canPlace}
              aria-label={`Place ${INGREDIENTS[group.type].label} in the ${recipeDisplayName(recipe)} column`}
              className={`classic-recipe-column-target ${canPlace ? "can-place" : ""}`}
              data-ingredient-drop-target="true"
              data-player-uid={props.player.uid}
              data-red-requirement={isRedRequirement(recipe, group.type) ? "true" : "false"}
              data-recipe-id={recipe.instanceId}
              data-recipe-display-slot={recipeIndex}
              data-slot-id={dropSlot.slotId}
              data-slot-type={dropSlot.type}
              key={`${recipe.instanceId}-${group.type}-column`}
              style={boxStyle(classicRecipeColumnBox(recipeIndex, groups.length, groupIndex, props.seatIndex, props.boardColor))}
              tabIndex={canPlace ? 0 : -1}
              title={`Place ${INGREDIENTS[group.type].label} in this column`}
              type="button"
              onClick={() => {
                if (!canPlace || !targetSlot) {
                  return;
                }
                if (props.selectedMarketToken) {
                  const tokenId = props.selectedMarketToken.id;
                  void props.onAction({
                    type: "takeAndPlaceMarketToken",
                    tokenId,
                    playerUid: props.player.uid,
                    recipeId: recipe.instanceId,
                    slotId: targetSlot.slotId,
                  });
                  return;
                }
                void props.onAction({
                  type: "placeSelected",
                  playerUid: props.player.uid,
                  recipeId: recipe.instanceId,
                  slotId: targetSlot.slotId,
                });
              }}
              onDragOver={(event) => {
                if (canUseColumns) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (!canUseColumns) {
                  return;
                }
                const dropped = readDroppedToken(event.dataTransfer);
                if (!dropped) {
                  return;
                }
                const slot = findRecipeGroupDropSlot(props.game, dropped.source, dropped.tokenId, group);
                if (!slot) {
                  return;
                }
                void props.onAction({
                  type: "placeToken",
                  source: dropped.source,
                  tokenId: dropped.tokenId,
                  playerUid: props.player.uid,
                  recipeId: recipe.instanceId,
                  slotId: slot.slotId,
                });
              }}
            />
          ) : null;

          // The target occupies the same calibrated hole as the actual
          // chip, even before it is filled or while the cards are moving.
          const visibleSlots = group.slots.filter(slot => slot.filled || slot.slotId===appleSlot);
          const filledSlots = visibleSlots.map((slot, filledIndex) => {
            const marked = slot.slotId===appleSlot;
            const raided = slot.slotId===raidSlot;
            const label = INGREDIENTS[slot.filled?.type ?? slot.type].label;
            return (
              <span
                aria-label={`${marked ? "Apple drop target, " : raided ? "Raid target, " : ""}${label} ${slot.filled ? "placed " : "space "}on ${recipeDisplayName(recipe)}`}
                role={marked || raided ? "img" : undefined}
                className={`classic-recipe-token-slot${slot.filled ? " is-filled" : ""}`}
                data-apple-target={marked ? slot.slotId : undefined}
                data-raid-target={raided ? slot.slotId : undefined}
                data-apple-stacked={marked && !filledIndex && visibleSlots.length>1 || undefined}
                data-recipe-display-slot={recipeIndex}
                key={slot.slotId}
                style={recipeSwapStyle(recipeIndex, props.swapping, index => {
                  const target = classicRecipeTargetNumber(index, groups.length, groupIndex, filledIndex);
                  return playerTargetBox(`reserve-${target}`, props.seatIndex, props.boardColor);
                })}
              >
                {slot.filled && <img key={slot.filled.tokenId} data-drop-id={slot.filled.usedWild ? slot.filled.tokenId : undefined}
                  src={ingredientArt(slot.filled.type)} alt="" />}
              </span>
            );
          });

          return columnTarget ? [columnTarget, ...filledSlots] : filledSlots;
        });
      })}
    </div>
  );
}

function classicRecipeTargetNumber(recipeIndex: number, requirementCount: number, groupIndex: number, slotIndex: number): number {
  const topTarget = classicRecipeTopTargetNumber(recipeIndex, requirementCount, groupIndex);
  return slotIndex === 0 ? topTarget + 6 : topTarget;
}

function classicRecipeTopTargetNumber(recipeIndex: number, requirementCount: number, groupIndex: number): number {
  const columns = requirementCount === 2 ? [0, 2] : requirementCount === 1 ? [1] : [0, 1, 2];
  const column = columns[groupIndex] ?? groupIndex;
  return (recipeIndex === 0 ? 1 : 4) + column;
}

function classicRecipeColumnBox(
  recipeIndex: number,
  requirementCount: number,
  groupIndex: number,
  seatIndex: number,
  boardColor?: BoardColor,
) {
  const topTarget = classicRecipeTopTargetNumber(recipeIndex, requirementCount, groupIndex);
  const topBox = playerTargetBox(`reserve-${topTarget}`, seatIndex, boardColor);
  const bottomBox = playerTargetBox(`reserve-${topTarget + 6}`, seatIndex, boardColor);
  const x = Math.min(topBox.x, bottomBox.x);
  const y = Math.min(topBox.y, bottomBox.y);
  return {
    x,
    y,
    width: Math.max(topBox.x + topBox.width, bottomBox.x + bottomBox.width) - x,
    height: Math.max(topBox.y + topBox.height, bottomBox.y + bottomBox.height) - y,
  };
}

function CompletedSweetsStrip(props: {
  displayRole: "self" | "focused" | "satellite";
  ownerName: string;
  recipes: CompletedRecipe[];
}) {
  const [expanded, setExpanded] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();

  const closeExpanded = useCallback(() => {
    setExpanded(false);
  }, []);

  useEffect(() => {
    if (!expanded) {
      return;
    }
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeExpanded();
        return;
      }
      if (event.key === "Tab") {
        const close = closeButtonRef.current;
        const last = close?.closest("[role=dialog]")?.querySelector<HTMLElement>(".sweet-sequence-card:last-child");
        if (event.shiftKey && document.activeElement === close) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          close?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    };
  }, [closeExpanded, expanded]);

  if (props.recipes.length === 0) {
    return null;
  }

  return (
    <>
      <section
        className={`cg completed-sweets-fan completed-sweets-row completed-sweets-flat completed-sweets-${props.displayRole}`}
        aria-label={`${props.ownerName} completed sweets`}
      >
        <button
          aria-controls={panelId}
          aria-expanded={expanded}
          className="completed-sweets-fan-trigger"
          data-sfx="card"
          ref={triggerRef}
          type="button"
          onClick={() => setExpanded(true)}
          aria-label={`Open ${props.ownerName}'s ${formatCount(props.recipes.length, "served sweet")}`}
        >
          <SweetSequence recipes={props.recipes} mode="row" />
        </button>
      </section>
      {expanded
        ? createPortal(
            <div
              className="completed-sweets-expanded"
              onPointerDown={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) {
                  closeExpanded();
                }
              }}
            >
              <section
                aria-label={`${props.ownerName}'s served sweets in order`}
                aria-modal="true"
                className="completed-sweets-expanded-panel"
                id={panelId}
                role="dialog"
              >
                <div className="completed-sweets-expanded-head">
                  <span>
                    <small>Served {props.recipes.length}</small>
                    <strong>{props.ownerName}'s heart chain</strong>
                  </span>
                  <button
                    aria-label="Close served sweets"
                    data-sfx="modal-close"
                    ref={closeButtonRef}
                    type="button"
                    onClick={closeExpanded}
                  >
                    Close
                  </button>
                </div>
                <div className="completed-sweets-expanded-scroll">
                  <SweetSequence recipes={props.recipes} mode="spread" />
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function SweetSequence(props: {
  recipes: CompletedRecipe[];
  mode: "row" | "spread" | "party";
}) {
  const [nameRecipeIndex, setNameRecipeIndex] = useState<number | null>(null);
  const spreadCardRefs = useRef<Array<HTMLLIElement | null>>([]);
  const nameWindowId = useId();
  const count = Math.max(1, props.recipes.length);
  const heartColors = useMemo(() => props.recipes.map(canonicalHeartColors), [props.recipes]);

  const closeCompletedSweetName = useCallback(() => {
    const trigger = nameRecipeIndex === null ? null : spreadCardRefs.current[nameRecipeIndex];
    setNameRecipeIndex(null);
    window.requestAnimationFrame(() => trigger?.focus());
  }, [nameRecipeIndex]);

  return (
    <>
    <ol
      className={`sweet-sequence sweet-sequence-${props.mode}`}
      style={{ "--sweet-count": count } as CSSProperties}
    >
      {props.recipes.map((recipe, index) => {
        const recipeFriends = heartColors[index];
        const previousFriends = index > 0 ? heartColors[index - 1] : null;
        const nextFriends = index < count - 1 ? heartColors[index + 1] : null;
        const endsHeartPair = Boolean(previousFriends && previousFriends[1] === recipeFriends[0]);
        const startsHeartPair = Boolean(nextFriends && recipeFriends[1] === nextFriends[0]);
        const formsHeart = endsHeartPair || startsHeartPair;
        return (
          <li
            aria-controls={props.mode === "spread" ? nameWindowId : undefined}
            aria-expanded={props.mode === "spread" ? nameRecipeIndex === index : undefined}
            aria-haspopup={props.mode === "spread" ? "dialog" : undefined}
            aria-label={`${recipeDisplayName(recipe)}, ${formatCount(recipe.points, "point")}${formsHeart ? ", forms a heart with an adjacent sweet" : ""}`}
            className={`sweet-sequence-card recipe-${recipe.color} ${startsHeartPair ? "heart-pair-start" : ""} ${endsHeartPair ? "heart-pair-end" : ""}`}
            data-sfx={props.mode === "spread" ? "card" : undefined}
            key={`${recipe.id}-${index}`}
            ref={(element) => {
              spreadCardRefs.current[index] = element;
            }}
            style={{ "--sweet-index": index } as CSSProperties}
            role={props.mode === "spread" ? "button" : undefined}
            tabIndex={props.mode === "spread" ? 0 : undefined}
            onClick={() => {
              if (props.mode === "spread") {
                setNameRecipeIndex(index);
              }
            }}
            onKeyDown={(event) => {
              if (props.mode === "spread" && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                setNameRecipeIndex(index);
              }
            }}
            title={`${recipeDisplayName(recipe)} · ${formatCount(recipe.points, "point")}`}
          >
            <SweetPrint
              recipe={recipe}
              alt={recipeDisplayName(recipe)}
              matchLeft={endsHeartPair}
              matchRight={startsHeartPair}
            />
          </li>
        );
      })}
    </ol>
    {nameRecipeIndex === null
      ? null
      : <SweetNameWindow
          id={nameWindowId}
          recipe={props.recipes[nameRecipeIndex]}
          onClose={closeCompletedSweetName}
        />}
    </>
  );
}

function SweetNameWindow(props: {
  id: string;
  recipe: Pick<RecipeCard, "id" | "name"> | Pick<CompletedRecipe, "id" | "name">;
  art?: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const englishName = recipeDisplayName(props.recipe);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      props.onClose();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [props.onClose]);

  return createPortal(
    <div
      className="sweet-name-window-backdrop"
      onPointerDown={(event) => {
        if (!(event.target instanceof Element) || !event.target.closest(".sweet-name-window")) {
          props.onClose();
        }
      }}
    >
      <section
        aria-labelledby={`${props.id}-title`}
        aria-modal="true"
        className="sweet-name-window"
        id={props.id}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="sweet-name-window-copy">
          <h2 id={`${props.id}-title`}>{englishName}</h2>
        </div>
        <ArtImage className="sweet-name-window-card" src={props.art ?? recipeArt(props.recipe)} alt={englishName} eager />
      </section>
    </div>,
    document.body,
  );
}

function RecipeCardView(props: {
  busy: boolean;
  cheatMode: boolean;
  game: GameSnapshot;
  isMyTurn: boolean;
  player: PlayerState;
  recipe: RecipeCard;
  selectedMarketToken: IngredientToken | null;
  slotIndex?: number;
  style?: CSSProperties;
  selectedToken: SelectedTokenView | null;
  onAction: (action: GameAction) => Promise<void>;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
  onCheatPointerDown: (event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>) => void;
}) {
  const [isNameWindowOpen, setIsNameWindowOpen] = useState(false);
  const nameWindowId = useId();

  const englishName = recipeDisplayName(props.recipe);
  const incoming = props.game.campaign?.crown?.move;
  const own = props.player.uid === activePlayer(props.game).uid;
  const offer = props.selectedMarketToken ?? props.selectedToken?.token;
  const open = props.recipe.slots.filter(slot=>!slot.filled);
  const lastSlot = open.length === 1 && open[0];
  const canPreviewGift = props.isMyTurn && !own && offer && lastSlot && canTokenFillSlot(offer,lastSlot);
  const gift = canPreviewGift && giftPoints(props.game, props.player.seat, props.recipe, lastSlot,
    !!props.selectedMarketToken || props.game.pickedThisTurnTokenIds.includes(offer.id));
  const showHearts = props.game.campaign && !props.game.campaign.rush && props.isMyTurn && own;
  const previous = props.player.completedRecipes.at(-1);
  const link = showHearts && linksTo(previous, props.recipe);
  const pair = showHearts && !props.player.activeRecipes.some(card=>linksTo(previous,card)) && servingPair(props.player.activeRecipes);
  const hint = gift ? `You +${gift} · ${props.player.displayName} +${props.recipe.points}`
    : link ? "♥ +1 invite" : pair ? pair.either ? "♥ Either order · +1 invite" : props.recipe===pair.first ? "♥ Serve first" : "♥ Then +1 invite"
    : undefined;
  const groups = groupRecipeSlots(props.recipe.slots);
  const extended = props.game.gameMode === "extended";
  const art = usePrintedRecipe(props.recipe, extended ? groups : undefined);

  return (
    <>
      <article
      className={`recipe-sheet recipe-${props.recipe.color} recipe-slot-${props.slotIndex ?? 0} ${props.cheatMode ? "is-cheat-draggable" : ""}`}
      data-cheat-recipe-slot-index={props.player.activeRecipes.indexOf(props.recipe)}
      data-recipe-instance-id={props.recipe.instanceId}
      aria-description={hint}
      data-crown-mark={incoming?.recipe===props.recipe.instanceId && !incoming.result ? incoming.kind : undefined}
      draggable={false}
      style={props.style}
      title={props.cheatMode ? "Drag this sweet to the trainer to remove it" : undefined}
      onDragStart={(event) => {
        if (!props.cheatMode) {
          return;
        }
        event.dataTransfer.setData(
          CHEAT_BOARD_RECIPE_MIME,
          JSON.stringify({
            playerUid: props.player.uid,
            recipeId: props.recipe.instanceId,
            slotIndex: props.slotIndex ?? 0,
          }),
        );
        event.dataTransfer.effectAllowed = "move";
      }}
      onPointerDown={(event) => {
        if (props.cheatMode) {
          props.onCheatPointerDown(event);
        }
      }}
      onMouseDown={(event) => {
        if (props.cheatMode) {
          props.onCheatPointerDown(event);
        }
      }}
    >
      <div className="recipe-art-panel" data-countdown={extended || undefined}>
        <ArtImage src={art.src} onLoad={art.onLoad} alt={englishName} eager decoding={props.game.phase === "openingDraft" ? "sync" : "async"} />
        {art.hops.map((style, i) => (
          <span
            key={i}
            className="recipe-digit-hop"
            aria-hidden="true"
            style={style as CSSProperties}
            onAnimationEnd={art.onHopEnd}
          />
        ))}
        <SlotGrid
          busy={props.busy}
          game={props.game}
          isMyTurn={props.isMyTurn}
          player={props.player}
          recipe={props.recipe}
          selectedMarketToken={props.selectedMarketToken}
          selectedToken={props.selectedToken}
          groups={groups}
          onAction={props.onAction}
          onSelectedMarketTokenChange={props.onSelectedMarketTokenChange}
        />
        <button
          aria-controls={nameWindowId}
          aria-expanded={isNameWindowOpen}
          aria-label={`Show the English name for ${englishName}`}
          className="sweet-name-selector"
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setIsNameWindowOpen(true);
          }}
          onMouseDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        />
      </div>
      <div className="recipe-heading">
        <strong>{recipeDisplayName(props.recipe)}</strong>
      </div>
      {hint && <span className="serving-hint" data-gift={!!gift}>
        {gift ? <><b>You +{gift}</b> <b>{props.player.displayName} +{props.recipe.points}</b></> : hint}
      </span>}
      </article>
      {isNameWindowOpen
        ? <SweetNameWindow
            id={nameWindowId}
            recipe={props.recipe}
            art={art.src}
            onClose={() => setIsNameWindowOpen(false)}
          />
        : null}
    </>
  );
}

function SlotGrid(props: {
  busy: boolean;
  game: GameSnapshot;
  isMyTurn: boolean;
  player: PlayerState;
  recipe: RecipeCard;
  selectedMarketToken: IngredientToken | null;
  selectedToken: SelectedTokenView | null;
  groups: readonly RequirementGroup[];
  onAction: (action: GameAction) => Promise<void>;
  onSelectedMarketTokenChange: (tokenId: string | null) => void;
}) {
  const { groups } = props;
  const targets = recipeTargetBoxes(props.recipe.id, groups.length);
  const c0 = props.selectedMarketToken ?? props.selectedToken?.token ?? null;

  return (
    <div className="c1q" data-requirement-count={groups.length}>
      {groups.map((group, groupIndex) => {
        const targetSlot = c0 ? group.openSlots.find((slot) => canTokenFillSlot(c0, slot)) ?? null : null;
        const canPlace = Boolean(props.isMyTurn && c0 && props.game.phase === "making" && targetSlot);
        const gift = canPlace && targetSlot && c0 && giftPoints(props.game, props.player.seat, props.recipe, targetSlot,
          !!props.selectedMarketToken || props.game.pickedThisTurnTokenIds.includes(c0.id));
        const completes = props.recipe.slots.every(slot=>slot.filled || slot===targetSlot);

        return (
          <RequirementButton
            busy={props.busy}
            canPlace={canPlace}
            dropSlot={group.openSlots[0] ?? null}
            preview={gift ? `You earn ${gift}. ` + (completes ? `${props.player.displayName} earns ${props.recipe.points} for finishing this sweet.` : "") : undefined}
            group={group}
            key={group.type}
            playerUid={props.player.uid}
            redRequirement={isRedRequirement(props.recipe, group.type)}
            recipeId={props.recipe.instanceId}
            style={boxStyle(targets[groupIndex] ?? { x: 4 + groupIndex * 32, y: 1.5, width: 29.44, height: 29.44 })}
            onDropToken={(source, tokenId) => {
              if (!props.isMyTurn || props.game.phase !== "making") {
                return;
              }
              const slot = findRecipeGroupDropSlot(props.game, source, tokenId, group);
              if (!slot) {
                return;
              }
              void props.onAction({
                type: "placeToken",
                source,
                tokenId,
                playerUid: props.player.uid,
                recipeId: props.recipe.instanceId,
                slotId: slot.slotId,
              });
            }}
            onPlace={() => {
              if (!targetSlot) {
                return;
              }
              if (props.selectedMarketToken) {
                const tokenId = props.selectedMarketToken.id;
                void props.onAction({
                  type: "takeAndPlaceMarketToken",
                  tokenId,
                  playerUid: props.player.uid,
                  recipeId: props.recipe.instanceId,
                  slotId: targetSlot.slotId,
                });
                return;
              }
              void props.onAction({
                type: "placeSelected",
                playerUid: props.player.uid,
                recipeId: props.recipe.instanceId,
                slotId: targetSlot.slotId,
              });
            }}
          />
        );
      })}
    </div>
  );
}

function RequirementButton(props: {
  preview?: string;
  busy: boolean;
  canPlace: boolean;
  dropSlot: RecipeSlot | null;
  group: RequirementGroup;
  playerUid: string;
  redRequirement: boolean;
  recipeId: string;
  style: CSSProperties;
  onDropToken: (source: TokenSource, tokenId: string) => void;
  onPlace: () => void;
}) {
  const remaining = props.group.openSlots.length;
  const isFilled = remaining === 0;
  const ingredient = INGREDIENTS[props.group.type];

  return (
    <button
      aria-label={isFilled ? `${ingredient.label} filled` : `needs ${remaining} ${ingredient.label}`}
      aria-description={props.preview}
      className={`c3 ${ingredient.css} ${isFilled ? "ca" : ""} ${props.canPlace ? "c2c" : ""}`}
      data-drop-id={props.group.slots.flatMap(slot => slot.filled?.usedWild ? [slot.filled.tokenId] : []).join(" ") || undefined}
      data-ingredient-drop-target="true"
      data-player-uid={props.playerUid}
      data-red-requirement={props.redRequirement ? "true" : "false"}
      data-recipe-id={props.recipeId}
      data-slot-id={props.dropSlot?.slotId ?? ""}
      data-slot-type={props.dropSlot?.type ?? props.group.type}
      data-crown-type={props.group.type}
      style={props.style}
      disabled={props.busy || !props.canPlace}
      title={isFilled ? `${ingredient.label} filled` : [`Needs ${remaining} ${ingredient.label}`,props.preview].filter(Boolean).join(". ")}
      type="button"
      onDragOver={(event) => {
        if (!props.busy && !isFilled) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        const dropped = readDroppedToken(event.dataTransfer);
        if (dropped) {
          props.onDropToken(dropped.source, dropped.tokenId);
        }
      }}
      onClick={props.onPlace}
    >
      {isFilled ? <span aria-hidden="true" className="requirement-complete-marker">✓</span> : null}
    </button>
  );
}

function readDroppedToken(dataTransfer: DataTransfer): { source: TokenSource; tokenId: string } | null {
  const json = dataTransfer.getData("application/x-ksp-token");
  if (json) {
    try {
      const parsed = JSON.parse(json) as { source?: string; tokenId?: string };
      if ((parsed.source === "hand" || parsed.source === "reserve") && parsed.tokenId) {
        return { source: parsed.source, tokenId: parsed.tokenId };
      }
    } catch {
      return null;
    }
  }

  const plain = dataTransfer.getData("text/plain");
  const [source, tokenId] = plain.split(":");
  if ((source === "hand" || source === "reserve") && tokenId) {
    return { source, tokenId };
  }
  return null;
}

function OpeningDraft(props: {
  album?: SoloProgress;
  advice: LearningOption[];
  busy: boolean;
  draft: NonNullable<ReturnType<typeof setupDraftForPlayer>>;
  isDraftTurn: boolean;
  onAction: (action: GameAction) => Promise<void>;
}) {
  const draft = props.draft;
  const guide = openingDraftGuide(draft, props.advice);
  const positions = (ids: string[]) => draft.choices.flatMap((card, index) =>
    ids.includes(card.instanceId) ? [["Left", "Center", "Right"][index]] : []).join(" + ");

  return (
    <div className="c1z">
      <section className="c27 ci">
        <div className="cy draft-head">
          <div>
            <p className="c1a">Random</p>
            <h2>Keep 2 sweets</h2>
          </div>
          {guide && (
            <div className="draft-coach" id="draft-coach-reason" role="status" aria-atomic="true">
              <CafeCoach />
              <strong>Café Coach · {guide.rank === 1 ? "Top pick" : "With your choice"} · {positions(guide.pair.map(card => card.instanceId))} · {guide.pair[0].points + guide.pair[1].points} pts</strong>
              <p>{guide.reason}</p>
              {!!guide.comparisons?.length && (
                <div className="draft-comparisons">
                  {guide.comparisons.map(option => (
                    <div key={option.rank}>
                      <strong>{option.rank === 1 ? "Top pick · " : "vs "}{positions(option.cardIds)} · {option.points} pts</strong>
                      <p>{option.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="c1t" style={{ "--sweet-back": `url("${DECK_ART.sweetBack}")` } as CSSProperties}>
          {draft.choices.map((recipe) => {
            const c0 = draft.selectedIds.includes(recipe.instanceId);
            const menu = finishingMenu(props.album, recipe.id);
            const hint = menu && "Serve this sweet to finish " + menu.title + " and earn its pin.";
            return (
              <button
                title={hint} aria-description={hint}
                aria-label={`${recipeDisplayName(recipe)}${c0 ? ", selected" : ""}`}
                aria-pressed={c0}
                className={`cn recipe-${recipe.color} ${c0 ? "c0" : ""}`}
                data-learning-card-id={recipe.instanceId}
                data-coach-target={guide?.nextCard === recipe.instanceId || undefined}
                aria-describedby={guide?.nextCard === recipe.instanceId ? "draft-coach-reason" : undefined}
                key={recipe.instanceId}
                type="button"
                disabled={props.busy || !props.isDraftTurn}
                onClick={() => void props.onAction({ type: "toggleOpeningChoice", cardId: recipe.instanceId })}
              >
                <ArtImage src={recipeArt(recipe)} alt="" eager decoding="sync" onLoad={event => {
                  const image = event.currentTarget;
                  image.parentElement?.style.setProperty("--art-ratio", String(image.naturalWidth / image.naturalHeight));
                }} />
                {menu && <Pin id={menu.pin} />}
                <span>{recipeDisplayName(recipe)}</span>
              </button>
            );
          })}
        </div>
        <div className="c1h">
          <span>{draft.selectedIds.length}/2 selected</span>
          <button
            className="c2"
            data-learning-action="confirm-opening"
            data-coach-target={guide && draft.selectedIds.length === 2 || undefined}
            aria-describedby={guide && draft.selectedIds.length === 2 ? "draft-coach-reason" : undefined}
            type="button"
            disabled={props.busy || !props.isDraftTurn || draft.selectedIds.length !== 2}
            onClick={() => void props.onAction({ type: "confirmOpeningChoice" })}
          >
            Confirm
          </button>
        </div>
      </section>
    </div>
  );
}

function ScoreTrack(props: { game: GameSnapshot; perspectivePlayerUid: string | null; profileAvatar: ProfileAvatar }) {
  const occupied = new Map<number, number>();

  return (
    <div className="c24" aria-hidden="true">
      {props.game.players.map((player, index) => {
        const wholeScore = Math.max(0, Math.trunc(player.score));
        const lapCount = props.game.gameMode === "extended" ? Math.floor(wholeScore / 50) : 0;
        const scoreIndex = props.game.gameMode === "extended" ? wholeScore % 50 : Math.min(49, wholeScore);
        const [x, y] = scoreTrackPoint(scoreIndex);
        const stack = occupied.get(scoreIndex) ?? 0;
        occupied.set(scoreIndex, stack + 1);
        const offset = markerOffset(stack);
        const profileAvatar = player.uid === props.perspectivePlayerUid ? props.profileAvatar : undefined;
        return (
          <span
            className={`c14 accent-${PLAYER_ACCENTS[index % PLAYER_ACCENTS.length]} ${props.game.currentPlayerIndex === index ? "ck" : ""} ${lapCount > 0 ? "has-lap-crowns" : ""}`}
            key={player.uid}
            title={`${formatCount(wholeScore, "point")}${lapCount > 0 ? ` with ${lapCount} completed lap${lapCount === 1 ? "" : "s"}` : ""}`}
            style={{
              left: `calc(${x}% + ${offset.x}px)`,
              top: `calc(${y}% + ${offset.y}px)`,
            }}
          >
            {lapCount > 0 ? (
              <span className="score-lap-crowns">
                {Array.from({ length: lapCount }, (_, crownIndex) => (
                  <img
                    src={masterCrown}
                    alt=""
                    className="score-lap-crown"
                    key={crownIndex}
                    style={
                      {
                        "--lap-index": crownIndex,
                        "--lap-tilt": `${crownIndex % 2 === 0 ? -4 : 4}deg`,
                      } as CSSProperties
                    }
                  />
                ))}
              </span>
            ) : null}
            <PlayerAvatarImage player={player} profileAvatar={profileAvatar}
              soul={isVoidDuel(props.game) && player.controller === "ai"} />
          </span>
        );
      })}
    </div>
  );
}

function ManualModalFallback(props: { onClose: () => void }) {
  return (
    <div className="c16" role="dialog" aria-modal="true" aria-label="Rules loading">
      <section className="ci">
        <strong>Rules are loading</strong>
        <button className="c8" type="button" onClick={props.onClose}>
          Close
        </button>
      </section>
    </div>
  );
}

function ArtImage(props: ImgHTMLAttributes<HTMLImageElement> & { eager?: boolean }) {
  const { eager, loading, onError, ...imageProps } = props;
  return (
    <img
      {...imageProps}
      draggable={false}
      loading={eager ? "eager" : loading ?? "lazy"}
      decoding={props.decoding ?? "async"}
      onError={(event) => {
        event.currentTarget.classList.add("c20");
        onError?.(event);
      }}
    />
  );
}

function turnHeadline(game: GameSnapshot, isMyTurn: boolean, isDraftTurn: boolean): string {
  if (game.phase === "finished") {
    const highScore = Math.max(...game.players.map((player) => player.score));
    const winnerCount = game.players.filter((player) => player.score === highScore).length;
    return game.winner ? `${game.winner} ${winnerCount > 1 ? "tie" : "wins"}` : "Final scores";
  }

  const player = turnOwner(game);
  if (game.phase === "openingDraft") {
    return isDraftTurn ? "CHOOSE 2 SWEETS" : "WAITING FOR SWEETS";
  }

  const ownsTurn = isMyTurn;
  if (ownsTurn) {
    return "YOUR TURN";
  }
  return `${player.displayName}'s turn`;
}

function turnOwner(game: GameSnapshot): PlayerState {
  if (game.phase === "openingDraft" && game.setupDraft) {
    return game.players[game.setupDraft.playerIndex];
  }
  return activePlayer(game);
}

function turnActionLabel(game: GameSnapshot): string {
  if (game.phase === "openingDraft") {
    return "Keep 2 sweets";
  }
  if (game.phase === "making") {
    if (isVoidDuel(game) || game.campaign?.crown) {
      if (game.turnHand.length) return game.turnHand.length === 1 ? "1 drop" : game.turnHand.length + " drops";
      if (!hasAvailableMarketPick(game)) return "Picks used";
    }
    return hasAvailableMarketPick(game) ? "Pick ingredients" : "Place ingredients";
  }
  if (game.phase === "party") {
    return "Pick a guest";
  }
  return "Scores";
}

function turnPrompt(game: GameSnapshot, c0: SelectedTokenView | null, placementStep: boolean): string {
  if (game.phase === "openingDraft") {
    return "Choose 2";
  }
  if (game.phase === "making") {
    if (game.turnHand[0]?.type === "wild") return game.turnHand.length > 1 ? "Place or store 2 Universal Drops" : "Place or store a Universal Drop";
    if (isBossParty(game) && hasAvailableMarketPick(game) && canPassBlockedTurn(game)) return "Clear tray space or pass";
    if (c0) {
      return `Place ${describeToken(c0.token)}`;
    }
    if (hasAvailableMarketPick(game)) {
      return `${Math.min(game.drawActionsTaken + 1, game.drawAllowance)} of ${game.drawAllowance}`;
    }
    if (game.turnHand.some((token) => game.conversionTokenIds.includes(token.id))) {
      return "Exchange or end to store";
    }
    if (placementStep) {
      return "Place or return";
    }
    if (game.campaign?.crown && !game.currentPlayerIndex) return "Use tray chips or end turn";
    return isVoidDuel(game) && game.currentPlayerIndex===0 ? "Use stored chips or end turn" : "Turn passing";
  }
  if (game.phase === "party") {
    const player = activePlayer(game);
    return `${player.guests.length + 1} of ${player.guestQuota}`;
  }
  return "Done";
}

function tokenClassName(token: Token | IngredientToken): string {
  if ("kind" in token && token.kind === "helper") {
    return HELPERS[token.helper].css;
  }
  return INGREDIENTS[token.type].css;
}

function markerOffset(index: number): { x: number; y: number } {
  const offsets = [
    { x: 0, y: 0 },
    { x: -12, y: 0 },
    { x: 12, y: 0 },
    { x: 0, y: 12 },
  ];
  return offsets[index] ?? { x: 0, y: 0 };
}
