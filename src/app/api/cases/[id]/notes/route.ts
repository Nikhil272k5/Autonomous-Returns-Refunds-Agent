import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api";
import { addNote } from "@/lib/cases/service";
import { noteSchema } from "@/lib/validation";

export const POST = route<{ id: string }>({ permission: "case:note" }, async (req, ctx, { id }) => {
  const { body } = await parseBody(req, noteSchema);
  const note = await addNote({ caseId: id, user: ctx.user!, body, correlationId: ctx.correlationId });
  return NextResponse.json({ id: note.id }, { status: 201 });
});
