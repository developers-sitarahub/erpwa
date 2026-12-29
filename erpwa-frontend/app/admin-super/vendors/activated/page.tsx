"use client";

import { useEffect, useState, useCallback } from "react";
import api from "@/lib/api";
import {
  Store,
  Loader2,
  Users,
  ShieldCheck,
  Building2,
  Globe,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
  Edit2,
  CreditCard,
} from "lucide-react";
import Link from "next/link";
import { toast } from "react-toastify";

type Owner = {
  id: string;
  name: string;
  email: string;
  onboardingStatus: string;
};

type Vendor = {
  id: string;
  name: string;
  businessCategory: string | null;
  country: string | null;
  whatsappStatus: string;
  createdAt: string;
  subscriptionStart?: string | null;
  subscriptionEnd?: string | null;
  userCount: number;
  owner: Owner | null;
  subscriptionPlan?: { id: string; name: string } | null;
};

function getSubscriptionStatus(endDate?: string | null) {
  if (!endDate) return null;
  const now = new Date();
  const end = new Date(endDate);
  const diffTime = end.getTime() - now.getTime();

  if (diffTime <= 0) {
    return { label: "Expired", isExpired: true, isWarning: false };
  }

  const days = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (days > 3650) {
    return {
      label: "Unlimited",
      isExpired: false,
      isWarning: false,
      isUnlimited: true,
    };
  }

  const hours = Math.floor(
    (diffTime % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60),
  );
  const minutes = Math.floor((diffTime % (1000 * 60 * 60)) / (1000 * 60));

  const pad = (num: number) => num.toString().padStart(2, "0");
  const label = `${pad(days)}d ${pad(hours)}h ${pad(minutes)}m left`;

  return { label, isExpired: false, isWarning: days <= 3, isUnlimited: false };
}

export default function ActivatedVendorsPage() {
  const [allVendors, setAllVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [editingVendor, setEditingVendor] = useState<{
    id: string;
    name: string;
    currentEnd: string | null;
  } | null>(null);
  const [newSubDate, setNewSubDate] = useState("");
  const [plans, setPlans] = useState<{ id: string; name: string }[]>([]);
  const [updatingPlan, setUpdatingPlan] = useState<string | null>(null);

  useEffect(() => {
    api
      .get("/super-admin/subscription-plans")
      .then((res) => setPlans(res.data))
      .catch((err) => console.error("Failed to load plans", err));
  }, []);

  const fetchVendors = useCallback(() => {
    setLoading(true);
    api
      .get("/super-admin/vendors")
      .then((r) => setAllVendors(r.data))
      .catch(() => toast.error("Failed to load vendors"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);

  const handleEditClick = (v: Vendor) => {
    setEditingVendor({
      id: v.id,
      name: v.name,
      currentEnd: v.subscriptionEnd || null,
    });
    if (v.subscriptionEnd) {
      const d = new Date(v.subscriptionEnd);
      const tzOffset = d.getTimezoneOffset() * 60000;
      const localISOTime = new Date(d.getTime() - tzOffset)
        .toISOString()
        .slice(0, 16);
      setNewSubDate(localISOTime);
    } else {
      setNewSubDate("");
    }
  };

  const submitUpdateSubscription = async () => {
    if (!editingVendor || !newSubDate) return;

    try {
      const newEndDate = new Date(newSubDate);

      await api.put(`/super-admin/vendors/${editingVendor.id}/subscription`, {
        subscriptionEnd: newEndDate.toISOString(),
      });
      toast.success("Subscription updated successfully");
      setEditingVendor(null);
      fetchVendors();
    } catch (err) {
      console.error(err);
      toast.error("Failed to update subscription");
    }
  };

  // Activated = owner activated via admin OR WhatsApp is already connected (old flow)
  const vendors = allVendors.filter(
    (v) =>
      v.owner?.onboardingStatus === "activated" ||
      v.whatsappStatus === "connected",
  );

  const filtered = vendors.filter(
    (v) =>
      v.name.toLowerCase().includes(search.toLowerCase()) ||
      (v.owner?.name ?? "").toLowerCase().includes(search.toLowerCase()) ||
      (v.owner?.email ?? "").toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-green-500/15 flex items-center justify-center">
            <ShieldCheck className="h-5 w-5 text-green-700 dark:text-green-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              Activated Vendors
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              All live &amp; active vendor accounts on the platform
            </p>
          </div>
        </div>
        <button
          onClick={fetchVendors}
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border hover:bg-muted text-sm text-muted-foreground transition"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Search + count */}
      <div className="flex items-center gap-3">
        <input
          type="text"
          placeholder="Search by vendor name, owner…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-sm rounded-lg border border-border bg-input px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring text-foreground placeholder:text-muted-foreground"
        />
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {filtered.length} of {vendors.length}
        </span>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-border gap-3">
          <ShieldCheck className="h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            No activated vendors yet
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-x-auto">
          <table className="w-full min-w-[800px] text-sm">
            <thead>
              <tr className="border-b border-border text-left bg-muted/30">
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Vendor
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Owner
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Category
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Users
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  WhatsApp
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Joined
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Subscription
                </th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((v) => (
                <tr key={v.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-green-500/10 flex items-center justify-center shrink-0">
                        <Store className="h-4 w-4 text-green-700 dark:text-green-400" />
                      </div>
                      <span className="font-semibold text-foreground">
                        {v.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    {v.owner ? (
                      <>
                        <p className="font-medium text-foreground">
                          {v.owner.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {v.owner.email}
                        </p>
                      </>
                    ) : (
                      <span className="text-muted-foreground italic text-xs">
                        No owner
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    {v.businessCategory || v.country ? (
                      <div className="space-y-0.5">
                        {v.businessCategory && (
                          <div className="flex items-center gap-1.5 text-xs text-foreground">
                            <Building2 className="h-3 w-3 text-muted-foreground" />
                            {v.businessCategory}
                          </div>
                        )}
                        {v.country && (
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Globe className="h-3 w-3" />
                            {v.country}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">
                        —
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <span className="inline-flex items-center gap-1.5 text-foreground">
                      <Users className="h-3.5 w-3.5 text-muted-foreground" />
                      {v.userCount}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                        v.whatsappStatus === "connected"
                          ? "bg-green-500/10 text-green-800 dark:text-green-400"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {v.whatsappStatus === "connected" ? (
                        <CheckCircle className="h-3 w-3" />
                      ) : (
                        <XCircle className="h-3 w-3" />
                      )}
                      {v.whatsappStatus.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-muted-foreground text-xs">
                    {new Date(v.createdAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </td>
                  <td className="px-5 py-4">
                    {(() => {
                      const status = getSubscriptionStatus(v.subscriptionEnd);
                      if (!status) {
                        return (
                          <span className="text-muted-foreground text-xs italic">
                            —
                          </span>
                        );
                      }

                      const { label, isExpired, isWarning, isUnlimited } =
                        status as any;

                      return (
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-medium ${
                                isExpired
                                  ? "text-destructive"
                                  : isWarning
                                    ? "text-orange-700 dark:text-orange-400"
                                    : "text-primary"
                              }`}
                            >
                              <Clock className="h-3 w-3" />
                              {label}
                            </span>
                            <button
                              onClick={() => handleEditClick(v)}
                              className="text-muted-foreground hover:text-primary transition-colors p-1"
                              title="Edit Subscription Date"
                            >
                              <Edit2 className="h-3 w-3" />
                            </button>
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {isUnlimited ? "Unlimited Access" : "Time Limited"}
                          </span>

                          <div className="mt-1 flex items-center gap-2">
                            {updatingPlan === v.id && (
                              <Loader2 className="h-3 w-3 animate-spin text-muted-foreground mr-1" />
                            )}
                            <select
                              className="text-xs bg-background border border-border rounded px-1.5 py-1 focus:ring-1 focus:ring-primary w-full outline-none"
                              value={v.subscriptionPlan?.id || ""}
                              onChange={async (e) => {
                                const newPlanId = e.target.value;
                                if (!newPlanId) return;
                                try {
                                  setUpdatingPlan(v.id);
                                  await api.put(
                                    `/super-admin/vendors/${v.id}/plan`,
                                    { subscriptionPlanId: newPlanId },
                                  );
                                  toast.success("Plan updated successfully");
                                  fetchVendors();
                                } catch (err: any) {
                                  toast.error(
                                    err.response?.data?.message ||
                                      "Failed to update plan",
                                  );
                                } finally {
                                  setUpdatingPlan(null);
                                }
                              }}
                              disabled={updatingPlan === v.id}
                            >
                              <option value="" disabled>
                                Select Plan
                              </option>
                              {plans.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <Link
                      href={`/admin-super/transactions?search=${encodeURIComponent(v.name)}`}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 dark:text-blue-400 hover:text-blue-600 hover:underline"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Transactions
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Subscription Modal */}
      {editingVendor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-card w-full max-w-md rounded-xl shadow-lg border border-border p-6 space-y-4">
            <h3 className="text-lg font-semibold text-foreground">
              Update Subscription
            </h3>
            <p className="text-sm text-muted-foreground">
              Select a new subscription end date for{" "}
              <strong>{editingVendor.name}</strong>.
            </p>
            <div>
              <input
                type="datetime-local"
                className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring text-foreground"
                value={newSubDate}
                onChange={(e) => setNewSubDate(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-3 pt-4">
              <button
                onClick={() => setEditingVendor(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:bg-muted transition"
              >
                Cancel
              </button>
              <button
                onClick={submitUpdateSubscription}
                disabled={!newSubDate}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition disabled:opacity-50"
              >
                Update
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
