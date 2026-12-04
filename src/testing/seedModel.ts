import { createModelEntry } from "@/models/types";
import { ZIBBY_TEXT_MODELS } from "@/providers-http/zibbyModels";
import { openSessionStore } from "@/storage/db";

/** Puts `count` catalog models in IndexedDB before the app opens, so the home screen starts in `ready` mode. */
export async function seedModels(count = 1): Promise<void> {
  const store = await openSessionStore();
  const picks = ZIBBY_TEXT_MODELS.slice(0, Math.max(1, count));
  await store.putModels(
    picks.map((m, index) =>
      createModelEntry({ label: `Seed ${index}`, provider: m.kind, model: m.id }, { now: 1000 + index }),
    ),
  );
  store.close();
}

/** Catalog model ids used by `seedModels` for the first `count` seats. */
export function seedModelIds(count: number): string[] {
  return ZIBBY_TEXT_MODELS.slice(0, Math.max(1, count)).map((m) => m.id);
}
