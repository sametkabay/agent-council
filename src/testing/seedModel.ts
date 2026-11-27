import { createModelEntry } from "@/models/types";
import { openSessionStore } from "@/storage/db";

/** Puts `count` models in IndexedDB before the app opens, so the home screen starts in `ready` mode. */
export async function seedModels(count = 1): Promise<void> {
  const store = await openSessionStore();
  await store.putModels(
    Array.from({ length: count }, (_, index) =>
      createModelEntry({ label: `Seed ${index}`, provider: "openai", model: `seed-${index}` }, { now: 1000 + index }),
    ),
  );
  store.close();
}
