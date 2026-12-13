"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/shared/badges";
import { ErrorState } from "@/components/shared/states";
import { ROLE_DESCRIPTIONS, type Role } from "@/lib/auth/permissions";
import { titleCase } from "@/lib/utils";

interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  lastActiveAt: string | null;
}
const ROLES: Role[] = ["ADMIN", "MANAGER", "SUPPORT_AGENT", "VIEWER"];

export function TeamManager({ canManage, meId }: { canManage: boolean; meId: string }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["team"],
    queryFn: () => api<{ users: User[] }>("/api/users"),
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "SUPPORT_AGENT" as Role });
  const [busy, setBusy] = useState(false);
  const [tempPw, setTempPw] = useState<string | null>(null);

  async function patch(id: string, body: { role?: Role; isActive?: boolean }) {
    try {
      await api(`/api/users/${id}`, { method: "PATCH", json: body });
      toast.success("Updated");
      await qc.invalidateQueries({ queryKey: ["team"] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Update failed");
    }
  }
  async function invite() {
    setBusy(true);
    try {
      const r = await api<{ temporaryPassword: string }>("/api/users", { method: "POST", json: form });
      setTempPw(r.temporaryPassword);
      await qc.invalidateQueries({ queryKey: ["team"] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Invite failed");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <ErrorState message="Couldn't load team." onRetry={() => void refetch()} />;
  if (isLoading || !data) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Team members</CardTitle>
          {canManage && (
            <Button
              size="sm"
              onClick={() => {
                setTempPw(null);
                setForm({ name: "", email: "", role: "SUPPORT_AGENT" });
                setOpen(true);
              }}
            >
              <UserPlus className="h-4 w-4" /> Invite member
            </Button>
          )}
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Team members</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium">
                      {u.name}
                      {u.id === meId && <span className="ml-2 text-xs text-slate-500">(you)</span>}
                    </p>
                    <p className="text-xs text-slate-600">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    {canManage && u.id !== meId ? (
                      <Select
                        aria-label={`Role for ${u.name}`}
                        className="h-8 w-44"
                        value={u.role}
                        onChange={(e) => void patch(u.id, { role: e.target.value as Role })}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {titleCase(r)}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge tone="blue">{titleCase(u.role)}</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {canManage && u.id !== meId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void patch(u.id, { isActive: !u.isActive })}
                      >
                        <Badge tone={u.isActive ? "green" : "slate"}>
                          {u.isActive ? "Active" : "Deactivated"}
                        </Badge>
                      </Button>
                    ) : (
                      <Badge tone={u.isActive ? "green" : "slate"}>
                        {u.isActive ? "Active" : "Deactivated"}
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {u.lastActiveAt ? new Date(u.lastActiveAt).toLocaleString() : "Never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Roles &amp; permissions</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 md:grid-cols-2">
            {ROLES.map((r) => (
              <div key={r} className="rounded-lg border border-slate-200 p-3">
                <dt className="font-medium">{titleCase(r)}</dt>
                <dd className="mt-1 text-sm text-slate-600">{ROLE_DESCRIPTIONS[r]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-slate-600">
            Refunds over $250 need a manager; over $1,000 need an administrator. Role changes are recorded in
            the audit log.
          </p>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Invite team member"
          description="Creates an account with a one-time temporary password (demo mode)."
        >
          {tempPw ? (
            <div className="space-y-3 p-5">
              <p className="text-sm">Share this one-time password securely. It will not be shown again.</p>
              <code className="block rounded bg-slate-100 p-3 text-sm">{tempPw}</code>
              <div className="flex justify-end">
                <Button onClick={() => setOpen(false)}>Done</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 p-5">
              <div>
                <Label htmlFor="inv-name">Name</Label>
                <Input
                  id="inv-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="inv-email">Email</Label>
                <Input
                  id="inv-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="inv-role">Role</Label>
                <Select
                  id="inv-role"
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {titleCase(r)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  loading={busy}
                  disabled={form.name.trim().length < 2 || !form.email.includes("@")}
                  onClick={() => void invite()}
                >
                  Send invite
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
