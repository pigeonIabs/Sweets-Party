import type { CharacterTokenId } from "../game/types";

export const PROFILE_AVATAR_STORAGE_KEY = "kirby-sweets:profile-avatar";

const STORAGE_VERSION = 1;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_STORED_AVATAR_BYTES = 180 * 1024;
const MAX_AVATAR_DIMENSION = 256;
const ACCEPTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type ProfileAvatarPresetId = CharacterTokenId;

export interface ProfileAvatarPreset {
  accent: string;
  id: ProfileAvatarPresetId;
  label: string;
  src: string;
}

export type ProfileAvatar =
  | { id: ProfileAvatarPresetId; kind: "preset"; label: string; src: string }
  | { id: "custom"; kind: "custom"; label: string; src: string };

export const PROFILE_AVATAR_PRESETS: readonly ProfileAvatarPreset[] = [
  {
    accent: "#f28caf",
    id: "kirby",
    label: "Kirby",
    src: "/Helper%20Characters/kirby-front.webp",
  },
  {
    accent: "#f0b85c",
    id: "bandana",
    label: "Bandana Waddle Dee",
    src: "/Helper%20Characters/bandana-front.webp",
  },
  {
    accent: "#e79567",
    id: "dedede",
    label: "King Dedede",
    src: "/Helper%20Characters/dedede-front.webp",
  },
  {
    accent: "#759bd4",
    id: "meta",
    label: "Meta Knight",
    src: "/Helper%20Characters/meta-front.webp",
  },
  {
    accent: "#4d85cf",
    id: "magolor",
    label: "Magolor",
    src: "/Character%20Tokens/magolor.webp?v=20260909-3",
  },
  {
    accent: "#ed73aa",
    id: "susie",
    label: "Susie",
    src: "/Character%20Tokens/susie.webp?v=20260909-3",
  },
  {
    accent: "#d99750",
    id: "rick",
    label: "Rick",
    src: "/Character%20Tokens/rick.webp?v=20260909-3",
  },
  {
    accent: "#8764b9",
    id: "coo",
    label: "Coo",
    src: "/Character%20Tokens/coo.webp?v=20260909-3",
  },
  {
    accent: "#27a4ce",
    id: "kine",
    label: "Kine",
    src: "/Character%20Tokens/kine.webp?v=20260909-3",
  },
  {
    accent: "#f07c31",
    id: "waddle-doo",
    label: "Waddle Doo",
    src: "/Character%20Tokens/waddle-doo.webp?v=20260909-3",
  },
  {
    accent: "#f0c92f",
    id: "yellow-kirby",
    label: "Yellow Kirby",
    src: "/Character%20Tokens/yellow-kirby.webp?v=20260909-3",
  },
  {
    accent: "#42afe0",
    id: "blue-kirby",
    label: "Blue Kirby",
    src: "/Character%20Tokens/blue-kirby.webp?v=20260909-3",
  },
  {
    accent: "#75cb4e",
    id: "green-kirby",
    label: "Green Kirby",
    src: "/Character%20Tokens/green-kirby.webp?v=20260909-3",
  },
  {
    accent: "#9560d6",
    id: "purple-kirby",
    label: "Purple Kirby",
    src: "/Character%20Tokens/purple-kirby.webp?v=20260909-3",
  },
  {
    accent: "#63743d",
    id: "shadow-kirby",
    label: "Shadow Kirby",
    src: "/Character%20Tokens/shadow-kirby.webp?v=20260909-3",
  },
] as const;

interface StoredPresetAvatar {
  kind: "preset";
  presetId: ProfileAvatarPresetId;
  version: typeof STORAGE_VERSION;
}

interface StoredCustomAvatar {
  dataUrl: string;
  kind: "custom";
  version: typeof STORAGE_VERSION;
}

type StoredAvatar = StoredPresetAvatar | StoredCustomAvatar;

export function getStoredProfileAvatar(
  storageKey = PROFILE_AVATAR_STORAGE_KEY,
  defaultPresetId: ProfileAvatarPresetId = "kirby",
): ProfileAvatar {
  const fallback = profileAvatarFromPreset(defaultPresetId);
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    return parseStoredAvatar(window.localStorage.getItem(storageKey), fallback);
  } catch {
    return fallback;
  }
}

export function profileAvatarFromPreset(presetId: ProfileAvatarPresetId): ProfileAvatar {
  const preset = PROFILE_AVATAR_PRESETS.find((candidate) => candidate.id === presetId) ?? PROFILE_AVATAR_PRESETS[0];
  return { id: preset.id, kind: "preset", label: preset.label, src: preset.src };
}

export function storeProfileAvatar(
  avatar: ProfileAvatar,
  storageKey = PROFILE_AVATAR_STORAGE_KEY,
): boolean {
  const storedAvatar: StoredAvatar = avatar.kind === "custom"
    ? { dataUrl: avatar.src, kind: "custom", version: STORAGE_VERSION }
    : { kind: "preset", presetId: avatar.id, version: STORAGE_VERSION };
  return writeStoredAvatar(storageKey, storedAvatar);
}

export async function createProfileAvatarFromFile(file: File): Promise<ProfileAvatar> {
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Choose a PNG, JPEG, or WebP image.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Choose an image up to 8 MB.");
  }

  const dataUrl = await createStoredAvatarDataUrl(file);
  return { id: "custom", kind: "custom", label: "Custom picture", src: dataUrl };
}

function parseStoredAvatar(rawValue: string | null, fallback: ProfileAvatar): ProfileAvatar {
  if (!rawValue) {
    return fallback;
  }

  try {
    const stored = JSON.parse(rawValue) as Partial<StoredAvatar>;
    if (stored.version !== STORAGE_VERSION) {
      return fallback;
    }
    if (stored.kind === "preset" && isPresetId(stored.presetId)) {
      return profileAvatarFromPreset(stored.presetId);
    }
    if (stored.kind === "custom" && isSafeStoredDataUrl(stored.dataUrl)) {
      return { id: "custom", kind: "custom", label: "Custom picture", src: stored.dataUrl };
    }
  } catch {
    return fallback;
  }

  return fallback;
}

function isPresetId(value: unknown): value is ProfileAvatarPresetId {
  return typeof value === "string" && PROFILE_AVATAR_PRESETS.some((preset) => preset.id === value);
}

function isSafeStoredDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= Math.ceil((MAX_STORED_AVATAR_BYTES * 4) / 3) + 128 &&
    /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)
  );
}

function writeStoredAvatar(storageKey: string, storedAvatar: StoredAvatar): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(storedAvatar));
    return true;
  } catch {
    return false;
  }
}

async function createStoredAvatarDataUrl(file: File): Promise<string> {
  const image = await loadImage(file);
  const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
  if (sourceSize < 1) {
    throw new Error("Choose an image with visible picture data.");
  }

  const sourceX = Math.max(0, (image.naturalWidth - sourceSize) / 2);
  const sourceY = Math.max(0, (image.naturalHeight - sourceSize) / 2);
  const candidateSizes = Array.from(
    new Set([MAX_AVATAR_DIMENSION, 224, 192, 160, 128].map((size) => Math.min(size, sourceSize))),
  );
  const qualities = [0.88, 0.78, 0.68, 0.58];
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) {
    throw new Error("Image editing is unavailable in this browser.");
  }

  let smallestBlob: Blob | null = null;
  for (const size of candidateSizes) {
    canvas.width = size;
    canvas.height = size;
    context.clearRect(0, 0, size, size);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.save();
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, size, size);
    context.restore();

    for (const quality of qualities) {
      const blob = await canvasToBlob(canvas, "image/webp", quality);
      if (!smallestBlob || blob.size < smallestBlob.size) {
        smallestBlob = blob;
      }
      if (blob.size <= MAX_STORED_AVATAR_BYTES) {
        return blobToDataUrl(blob);
      }
    }
  }

  if (smallestBlob && smallestBlob.size <= MAX_STORED_AVATAR_BYTES) {
    return blobToDataUrl(smallestBlob);
  }
  throw new Error("Choose an image with fewer tiny details and try again.");
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Choose another image file and try again."));
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Image editing is unavailable in this browser."));
        }
      },
      type,
      quality,
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Choose another image file and try again."));
    reader.readAsDataURL(blob);
  });
}
