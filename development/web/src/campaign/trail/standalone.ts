import { mountPreview } from "./preview";
import { stops } from "./tour";

const url = new URL(window.location.href);
const start = stops[Number(url.searchParams.get("maps"))-1] ?? "grove";
mountPreview(document.body,start);
