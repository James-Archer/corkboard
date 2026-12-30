export interface TurnServerConfig {
  url: string;
  username: string;
  credential: string;
}

export interface UserPreferences {
  displayName: string;
  lastBoardId: string | null;
  turnServer: TurnServerConfig | null;
}

const PREFS_KEY = 'corkboard:prefs:v1';

const ADJECTIVES = ['Sunny', 'Maple', 'Cedar', 'Amber', 'Moss', 'River', 'Cloud', 'Coral'];
const NOUNS = ['Pin', 'Fox', 'Owl', 'Finch', 'Badger', 'Acorn', 'Pebble', 'Wren'];

function randomGuestName(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)] ?? 'Sunny';
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)] ?? 'Pin';
  return `${adj} ${noun}`;
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) {
      const defaults: UserPreferences = {
        displayName: randomGuestName(),
        lastBoardId: null,
        turnServer: null,
      };
      savePreferences(defaults);
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName.trim()
          : randomGuestName(),
      lastBoardId: typeof parsed.lastBoardId === 'string' ? parsed.lastBoardId : null,
      turnServer:
        parsed.turnServer && typeof parsed.turnServer.url === 'string' && parsed.turnServer.url.trim()
          ? {
              url: parsed.turnServer.url.trim(),
              username: String(parsed.turnServer.username ?? ''),
              credential: String(parsed.turnServer.credential ?? ''),
            }
          : null,
    };
  } catch {
    return {
      displayName: randomGuestName(),
      lastBoardId: null,
      turnServer: null,
    };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore localStorage quota or private mode failures
  }
}
