import { editorialImageSourceUrl } from "../editorial";
import {
  negotiatedImageFormat,
  publicImagePrefixes,
  publicImagePresetWidths,
  PublicImageClass,
  PublicImagePreset,
} from "../contract";
import type {
  InvalidPublicImageRequestLogEvent,
  ParsedImageRequest,
  PublicImageRouteTemplate,
  PublicImageWorkerConfiguration,
} from "./workerTypes";

const allowedWidths: Record<
  PublicImageClass,
  Partial<Record<PublicImagePreset, readonly number[]>>
> = publicImagePresetWidths;

function isAllowedRequestUrl(request: Request, url: URL, configuration: PublicImageWorkerConfiguration): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (url.protocol !== "https:" || url.host !== configuration.publicHost) return false;
  return !url.username && !url.password && !url.search && !url.hash;
}

function parseRoute(pathname: string) {
  const match = /^\/v1\/(ad|profile|editorial)\/([a-z]+)\/(\d+)\/(.+)$/.exec(pathname);
  if (!match) return null;
  const imageClass = match[1] as PublicImageClass;
  const preset = match[2] as PublicImagePreset;
  const width = Number(match[3]);
  if (!allowedWidths[imageClass][preset]?.includes(width)) return null;
  return { imageClass, preset, width, encodedKey: match[4] };
}

function decodedKey(encodedKey: string): string | null {
  try {
    return decodeURIComponent(encodedKey);
  }
  catch {
    return null;
  }
}

function isSafeKey(key: string, imageClass: PublicImageClass): boolean {
  return key.startsWith(publicImagePrefixes[imageClass])
    && /^[A-Za-z0-9._/-]+$/.test(key)
    && key.split("/").every(segment => segment && segment !== "." && segment !== "..");
}

export function parseRequest(
  request: Request,
  configuration: PublicImageWorkerConfiguration,
): ParsedImageRequest | null {
  const url = new URL(request.url);
  if (!isAllowedRequestUrl(request, url, configuration)) return null;
  const route = parseRoute(url.pathname);
  if (!route) return null;
  const key = decodedKey(route.encodedKey);
  if (key === null || !isSafeKey(key, route.imageClass)) return null;
  if (route.imageClass === "editorial" && !editorialImageSourceUrl(key, configuration.editorialOrigin ?? "")) return null;

  return {
    imageClass: route.imageClass,
    preset: route.preset,
    width: route.width,
    key,
    format: negotiatedImageFormat(request.headers.get("accept")),
  };
}

export function publicImageRouteTemplate(pathname: string): PublicImageRouteTemplate | undefined {
  return /^\/v1\/[^/]+\/[^/]+\/[^/]+\/.+$/.test(pathname) ? "/v1/:class/:preset/:width/:key" : undefined;
}

export function invalidPublicImageRequestEvent(routeTemplate: PublicImageRouteTemplate): InvalidPublicImageRequestLogEvent {
  return {
    cache: "uninspected",
    reason: "invalid_public_image_request",
    result: "rejected",
    routeTemplate,
    status: 400,
  };
}
