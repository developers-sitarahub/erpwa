import { MapPin } from "lucide-react";
import type { SharedLocation } from "@/lib/messageLinks";

const ZOOM = 15;
const TILE = 256;
/** Largest size the map is drawn at, in pixels. */
const WIDTH = 300;
const HEIGHT = 160;

/** The map squares around a place, and where each sits from the map's centre. */
function getTiles({ latitude, longitude }: SharedLocation) {
  const count = 2 ** ZOOM;
  const angle = (latitude * Math.PI) / 180;
  const x = ((longitude + 180) / 360) * count * TILE;
  const y =
    ((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * count * TILE;

  const tiles = [];
  for (let row = Math.floor((y - HEIGHT / 2) / TILE); row * TILE < y + HEIGHT / 2; row++) {
    for (let col = Math.floor((x - WIDTH / 2) / TILE); col * TILE < x + WIDTH / 2; col++) {
      tiles.push({
        // The map wraps around at the date line
        src: `https://tile.openstreetmap.org/${ZOOM}/${(col + count) % count}/${row}.png`,
        left: Math.round(col * TILE - x),
        top: Math.round(row * TILE - y),
      });
    }
  }
  return tiles;
}

/** A shared location as a small map that opens Google Maps, as in WhatsApp. */
export default function LocationCard({ location }: { location: SharedLocation }) {
  return (
    <div className="relative w-75 max-w-full">
      <a
        href={location.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block"
        aria-label={`Open ${location.name} in Google Maps`}
      >
        <span
          className="relative block overflow-hidden rounded-md bg-muted"
          style={{ height: HEIGHT }}
        >
          <span className="absolute top-1/2 left-1/2 dark:brightness-90 dark:hue-rotate-180 dark:invert">
            {getTiles(location).map((tile) => (
              // eslint-disable-next-line @next/next/no-img-element -- map squares are already small
              <img
                key={tile.src}
                src={tile.src}
                alt=""
                className="absolute max-w-none"
                style={{ left: tile.left, top: tile.top, width: TILE, height: TILE }}
              />
            ))}
          </span>
          <MapPin
            className="absolute top-1/2 left-1/2 h-9 w-9 -translate-x-1/2 -translate-y-full fill-red-600 text-white drop-shadow"
            aria-hidden="true"
          />
        </span>
        <span className="block px-2 pt-1.5 text-sm font-medium break-words">
          {location.name}
        </span>
        {location.address && (
          <span className="block px-2 text-xs break-words whitespace-pre-line text-wa-date">
            {location.address}
          </span>
        )}
      </a>
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
        className="absolute right-0 rounded-tl-sm rounded-br-md bg-white/80 px-1 text-[10px] leading-4 text-gray-700 hover:underline dark:bg-black/60 dark:text-gray-200"
        style={{ top: HEIGHT - 16 }}
      >
        © OpenStreetMap
      </a>
    </div>
  );
}
