import { expect, it, vi } from "vitest";
import { createAdUpdate } from "@tudomacae/ads/adUpdate";

const legacy = { id: "photo", path: "ads/photo.webp", order: 0, description: "d".repeat(301) };
const fields = { id: "ad", categoryId: "cat", subcategoryId: "sub", title: "Bicicleta nova", text: "Bicicleta em bom estado" };

function compose() {
  const update = vi.fn(async () => undefined);
  return { update, edit: createAdUpdate({ read: async () => ({ images: [legacy] }), update }) };
}

it("keeps a stored photo text beyond the limit while the owner edits something else", async () => {
  const { edit, update } = compose();
  await edit.update({ ...fields, images: [{ ...legacy, title: "" }] });
  expect(update).toHaveBeenCalledWith("ad", expect.objectContaining({ title: "Bicicleta nova", images: [expect.objectContaining({ description: legacy.description })] }));
});

it("limits a photo text that the owner changes, and takes each photo once", async () => {
  const { edit, update } = compose();
  await expect(edit.update({ ...fields, images: [{ ...legacy, description: "e".repeat(301) }] })).rejects.toThrow("Use até 300 caracteres na descrição da foto.");
  await expect(edit.update({ ...fields, images: [{ ...legacy, title: "t".repeat(141) }] })).rejects.toThrow("Use até 140 caracteres no título da foto.");
  await expect(edit.update({ ...fields, images: [legacy, legacy] })).rejects.toMatchObject({ code: "conflict" });
  expect(update).not.toHaveBeenCalled();
  await edit.update({ ...fields, images: [{ ...legacy, title: "t".repeat(140), description: "e".repeat(300) }] });
  expect(update).toHaveBeenCalledOnce();
});
