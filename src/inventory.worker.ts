import { loadInventory } from "./inventory.ts";
import { createDispatcher } from "./inventory-dispatch.ts";
import { inventoryRequestSchema } from "./inventory-protocol.ts";
import type { InventoryResponse } from "./inventory-protocol.ts";

function reply(response: InventoryResponse) {
  globalThis.postMessage(response);
}
const dispatcher = createDispatcher(
  (request) => loadInventory(request.base, request.dataset),
  reply,
);
globalThis.addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = inventoryRequestSchema.safeParse(event.data);
  if (request.success) {
    dispatcher.receive(request.data);
    return;
  }
  if (
    typeof event.data === "object" &&
    event.data !== null &&
    "id" in event.data &&
    typeof event.data.id === "number" &&
    Number.isSafeInteger(event.data.id) &&
    event.data.id >= 0
  ) {
    reply({ id: event.data.id, kind: "error", message: "Invalid inventory request." });
  }
});
