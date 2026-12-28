"use client";

import PhoneNumber from "@/components/phoneNumber";
import { useState, useEffect, Suspense, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    ArrowLeft,
    Download,
    Eye,
    FileText,
    Filter,
    X,
    ChevronLeft,
    ChevronRight,
    Trash2,
    Layers,
    ChevronDown,
    RefreshCw
} from "lucide-react";
import api from "@/lib/api";
import { toast } from "react-toastify";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

interface ConfirmationToastProps {
    closeToast?: () => void;
    message: string;
    description: string;
    onConfirm: () => void;
    confirmLabel?: string;
}

const ConfirmationToast = ({
    closeToast,
    message,
    description,
    onConfirm,
    confirmLabel = "Confirm",
}: ConfirmationToastProps) => (
    <div className="flex flex-col gap-2">
        <p className="font-semibold text-sm text-foreground">{message}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
        <div className="flex gap-2 mt-2 justify-end">
            <button
                onClick={closeToast}
                className="px-3 py-1.5 text-xs font-medium bg-muted text-foreground rounded-md hover:bg-muted/80 transition-colors"
            >
                Cancel
            </button>
            <button
                onClick={() => {
                    onConfirm();
                    if (closeToast) closeToast();
                }}
                className="px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors"
            >
                {confirmLabel}
            </button>
        </div>
    </div>
);

interface Flow {
    id: string;
    name: string;
    status: string;
    category?: string;
}

interface FlowResponse {
    id: string;
    createdAt: string;
    status: string;
    responseData: Record<string, string | number | boolean | null | undefined>;
    flow?: {
        name: string;
        category: string;
    };
    conversation?: {
        lead?: {
            phoneNumber?: string;
            email?: string;
            companyName?: string;
        }
    }
}

interface Pagination {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

function ResponsesContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const flowIdParam = searchParams.get("flowId");

    const [flows, setFlows] = useState<Flow[]>([]);
    const [selectedFlowId, setSelectedFlowId] = useState<string>(flowIdParam || "all");
    const [loadingFlows, setLoadingFlows] = useState(true);

    const [loading, setLoading] = useState(false);
    const [responses, setResponses] = useState<FlowResponse[]>([]);
    const [selectedResponse, setSelectedResponse] = useState<FlowResponse | null>(null);
    const [pagination, setPagination] = useState<Pagination>({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0
    });
    const [statusFilter, setStatusFilter] = useState("all");

    const fetchFlows = useCallback(async () => {
        try {
            setLoadingFlows(true);
            const response = await api.get("/whatsapp/flows");
            const flowsData = response.data.flows || [];
            setFlows(flowsData);

            if (flowIdParam && flowsData.find((f: Flow) => f.id === flowIdParam)) {
                setSelectedFlowId(flowIdParam);
            }
        } catch (error) {
            console.error("Error fetching flows:", error);
            toast.error("Failed to load flows list");
        } finally {
            setLoadingFlows(false);
        }
    }, [flowIdParam]);

    const fetchResponses = useCallback(async (page: number, silent = false) => {
        if (!selectedFlowId) return;

        try {
            if (!silent) setLoading(true);
            const queryParams = new URLSearchParams({
                page: page.toString(),
                limit: pagination.limit.toString(),
                ...(statusFilter !== "all" && { status: statusFilter })
            });

            const response = await api.get(
                `/whatsapp/flows/${selectedFlowId}/responses?${queryParams.toString()}`
            );

            setResponses(response.data.responses || []);
            setPagination(prev => ({
                ...prev,
                page,
                total: response.data.pagination?.total || 0,
                totalPages: response.data.pagination?.totalPages || 0
            }));
        } catch (error) {
            console.error("Error fetching responses:", error);
            if (!silent) toast.error("Failed to load responses");
            if (!silent) setResponses([]); // Only clear if not a silent refresh
        } finally {
            if (!silent) setLoading(false);
        }
    }, [selectedFlowId, pagination.limit, statusFilter]);

    useEffect(() => {
        fetchFlows();
    }, [fetchFlows]);

    useEffect(() => {
        if (selectedFlowId) {
            // Update URL
            const url = new URL(window.location.href);
            url.searchParams.set("flowId", selectedFlowId);
            window.history.pushState({}, "", url.toString());

            fetchResponses(1);
        } else {
            setResponses([]);
            setPagination({ page: 1, limit: 20, total: 0, totalPages: 0 });
        }
    }, [selectedFlowId, fetchResponses]);

    // Add auto-polling every 15 seconds
    useEffect(() => {
        let interval: NodeJS.Timeout | undefined;
        if (selectedFlowId && selectedFlowId !== "all" && pagination.page === 1) {
            interval = setInterval(() => {
                fetchResponses(1, true); // Silent refresh
            }, 15000);
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [selectedFlowId, pagination.page, fetchResponses]);

    const exportResponses = async () => {
        if (!selectedFlowId) return;

        try {
            const response = await api.get(
                `/whatsapp/flows/${selectedFlowId}/responses?limit=10000`
            );
            const data = response.data.responses || [];
            const csv = convertToCSV(data);
            const blob = new Blob([csv], { type: "text/csv" });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            const flowName = flows.find(f => f.id === selectedFlowId)?.name || selectedFlowId;
            a.href = url;
            a.download = `flow-responses-${flowName}-${new Date().toISOString().split("T")[0]}.csv`;
            a.click();
            toast.success("Responses exported!");
        } catch {
            toast.error("Failed to export responses");
        }
    };

    const handleDeleteResponse = (responseId: string) => {
        toast(
            <ConfirmationToast
                message="Delete this response?"
                description="This action cannot be undone."
                confirmLabel="Delete"
                onConfirm={async () => {
                    try {
                        const response = await api.delete(`/whatsapp/flows/${selectedFlowId}/responses/${responseId}`);
                        if (response.data.success) {
                            toast.success("Response deleted successfully");
                            fetchResponses(pagination.page);
                        }
                    } catch (error) {
                        console.error("Error deleting response:", error);
                        toast.error("Failed to delete response");
                    }
                }}
            />,
            { autoClose: false, closeOnClick: false }
        );
    };

    const convertToCSV = (data: FlowResponse[]) => {
        if (data.length === 0) return "";
        const dynamicKeys = new Set<string>();
        data.forEach(item => {
            const responseData = item.responseData || {};
            if (typeof responseData === 'object') {
                Object.keys(responseData).forEach(key => {
                    if (key !== 'flow_token') dynamicKeys.add(key);
                });
            }
        });
        const sortedKeys = Array.from(dynamicKeys).sort();
        const headers = ["Date", "Phone", "Email", "Company", "Flow", "Category", "Status", ...sortedKeys];

        const escapeCsv = (str: string) => {
            if (str == null) return "";
            if (typeof str === 'object') return `"${String(JSON.stringify(str)).replace(/"/g, '""')}"`;
            return `"${String(str).replace(/"/g, '""')}"`;
        };

        const rows = data.map((item: FlowResponse) => {
            const responseData = item.responseData || {};
            const row = [
                new Date(item.createdAt).toLocaleString(),
                item.conversation?.lead?.phoneNumber || "",
                item.conversation?.lead?.email || "",
                item.conversation?.lead?.companyName || "",
                item.flow?.name || "",
                item.flow?.category || "",
                item.status,
            ];
            sortedKeys.forEach(key => {
                const value = responseData[key];
                row.push(value !== undefined && value !== null ? String(value) : "");
            });
            return row;
        });

        return [headers.join(","), ...rows.map((row) => row.map(escapeCsv).join(","))].join("\n");
    };

    return (
        <div className="min-h-screen bg-background p-6">
            <div className="max-w-7xl mx-auto space-y-6">

                {/* Header */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <button onClick={() => router.push("/admin/flows")} className="p-2 hover:bg-muted rounded-full transition-colors">
                            <ArrowLeft className="w-5 h-5 text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
                                <FileText className="w-6 h-6 text-primary" />
                                Flow Responses
                            </h1>
                            <p className="text-muted-foreground">View and manage collected data</p>
                        </div>
                    </div>

                    {/* Controls */}
                    <div className="flex flex-col md:flex-row gap-3 w-full md:w-auto">
                        {/* Flow Selector */}
                        <div className="relative w-full md:w-64">
                            <Layers className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <select
                                value={selectedFlowId}
                                onChange={(e) => setSelectedFlowId(e.target.value)}
                                className="w-full pl-9 pr-4 py-2 bg-card border border-input rounded-lg appearance-none focus:outline-none focus:ring-2 focus:ring-ring"
                                disabled={loadingFlows}
                            >
                                <option value="all">All Flows</option>
                                {flows.map((flow) => (
                                    <option key={flow.id} value={flow.id}>
                                        {flow.name} ({flow.status})
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                        </div>

                        {/* Status Filter */}
                        <div className="relative">
                            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="w-full pl-9 pr-4 py-2 bg-card border border-input rounded-lg appearance-none focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
                                disabled={!selectedFlowId}
                            >
                                <option value="all">All Status</option>
                                <option value="completed">Completed</option>
                                <option value="dropped">Dropped</option>
                            </select>
                        </div>

                        <div className="flex gap-2">
                            <button
                                onClick={() => fetchResponses(pagination.page)}
                                disabled={loading || !selectedFlowId}
                                className="flex items-center justify-center gap-2 px-4 py-2 bg-card border border-border hover:bg-muted text-foreground rounded-lg font-medium transition-colors disabled:opacity-50"
                                title="Refresh data"
                            >
                                <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
                            </button>

                            <button
                                onClick={exportResponses}
                                disabled={!selectedFlowId || responses.length === 0}
                                className="flex items-center justify-center gap-2 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-medium transition-colors disabled:opacity-50 shadow-sm"
                            >
                                <Download className="w-4 h-4" />
                                Export
                            </button>
                        </div>
                    </div>
                </div>

                {/* Content Table */}
                <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden min-h-100">
                    {!selectedFlowId ? (
                        <div className="flex flex-col items-center justify-center h-full py-20 text-center">
                            <FileText className="w-16 h-16 text-muted-foreground/30 mb-4" />
                            <h3 className="text-lg font-semibold text-foreground">No Flow Selected</h3>
                            <p className="text-muted-foreground mt-2 max-w-sm">
                                Please select a flow from the dropdown above to view its responses.
                            </p>
                        </div>
                    ) : loading && responses.length === 0 ? (
                        <div className="text-center py-20">
                            <div className="inline-block w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                            <p className="text-muted-foreground mt-4">Loading responses...</p>
                        </div>
                    ) : responses.length === 0 ? (
                        <div className="text-center py-20 bg-muted/5 h-full">
                            <FileText className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
                            <h3 className="text-lg font-medium text-foreground">No responses yet</h3>
                            <p className="text-muted-foreground mt-1">When users complete this flow, their data will appear here.</p>
                        </div>
                    ) : (
                        <>
                            {(() => {
                                const allFields = new Set<string>();
                                responses.forEach(item => {
                                    const data = item.responseData || {};
                                    Object.keys(data).forEach(key => {
                                        if (key !== 'flow_token') allFields.add(key);
                                    });
                                });
                                const fieldColumns = Array.from(allFields).sort();

                                return (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm text-left">
                                            <thead className="bg-muted/50 text-muted-foreground font-medium border-b border-border sticky top-0">
                                                <tr>
                                                    <th className="px-4 py-3 whitespace-nowrap bg-muted/50">Date</th>
                                                    <th className="px-4 py-3 whitespace-nowrap bg-muted/50">Phone</th>
                                                    <th className="px-4 py-3 whitespace-nowrap bg-muted/50">Status</th>
                                                    <th className="px-4 py-3 whitespace-nowrap bg-muted/50">Flow</th>
                                                    <th className="px-4 py-3 whitespace-nowrap bg-muted/50">Category</th>
                                                    {fieldColumns.map(field => (
                                                        <th key={field} className="px-4 py-3 whitespace-nowrap bg-primary/5 text-primary capitalize">
                                                            {field.replace(/_/g, ' ')}
                                                        </th>
                                                    ))}
                                                    <th className="px-4 py-3 text-right whitespace-nowrap bg-muted/50 sticky right-0">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border">
                                                {responses.map((item) => (
                                                    <tr key={item.id} className="hover:bg-muted/30 transition-colors">
                                                        <td className="px-4 py-3 text-foreground whitespace-nowrap">
                                                            <div className="flex flex-col">
                                                                <span className="font-medium text-xs">{new Date(item.createdAt).toLocaleDateString()}</span>
                                                                <span className="text-[10px] text-muted-foreground">{new Date(item.createdAt).toLocaleTimeString()}</span>
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            <span className="font-medium text-foreground text-xs"><PhoneNumber phone={item.conversation?.lead?.phoneNumber} /></span>
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium capitalize
                                                                ${item.status === 'completed' ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 text-gray-800 dark:bg-card dark:text-muted-foreground'}
                                                            `}>
                                                                {item.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            <span className="font-medium text-foreground text-xs">{item.flow?.name || "—"}</span>
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap font-medium text-foreground text-xs">
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary/5 text-primary border border-primary/10">
                                                                {item.flow?.category?.replace(/_/g, ' ') || "—"}
                                                            </span>
                                                        </td>
                                                        {fieldColumns.map(field => (
                                                            <td key={field} className="px-4 py-3 max-w-50 truncate text-foreground text-xs">
                                                                {(() => {
                                                                    const val = item.responseData?.[field];
                                                                    return val === undefined || val === null || val === '' ? '—' : (typeof val === 'object' ? JSON.stringify(val) : String(val));
                                                                })()}
                                                            </td>
                                                        ))}
                                                        <td className="px-4 py-3 text-right whitespace-nowrap sticky right-0 bg-card">
                                                            <div className="flex items-center justify-end gap-1">
                                                                <button
                                                                    onClick={() => setSelectedResponse(item)}
                                                                    className="inline-flex items-center gap-1 px-2 py-1 bg-accent text-accent-foreground hover:bg-accent/70 rounded text-[10px] font-medium transition-colors"
                                                                >
                                                                    <Eye className="w-3 h-3" />
                                                                    View
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDeleteResponse(item.id)}
                                                                    className="inline-flex items-center gap-1 px-2 py-1 bg-red-100 hover:bg-red-200 dark:hover:bg-red-900/50 text-red-800 dark:bg-red-900/30 dark:text-red-400 rounded text-[10px] font-medium transition-colors"
                                                                >
                                                                    <Trash2 className="w-3 h-3" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                );
                            })()}

                            {/* Pagination */}
                            <div className="flex items-center justify-between p-4 border-t border-border bg-muted/20">
                                <p className="text-sm text-muted-foreground">
                                    Page {pagination.page} of {pagination.totalPages || 1}
                                </p>
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => fetchResponses(pagination.page - 1)}
                                        disabled={pagination.page <= 1}
                                        className="p-2 border rounded-md hover:bg-background disabled:opacity-50"
                                    >
                                        <ChevronLeft className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => fetchResponses(pagination.page + 1)}
                                        disabled={pagination.page >= pagination.totalPages}
                                        className="p-2 border rounded-md hover:bg-background disabled:opacity-50"
                                    >
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Detail Modal */}
            <AnimatePresence>
                {selectedResponse && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                        onClick={() => setSelectedResponse(null)}
                    >
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-card w-full max-w-2xl max-h-[85vh] rounded-xl shadow-2xl flex flex-col border border-border"
                        >
                            <div className="flex items-center justify-between p-5 border-b border-border">
                                <div>
                                    <h3 className="text-lg font-bold text-foreground">Response Details</h3>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        Submitted on {new Date(selectedResponse.createdAt).toLocaleString()}
                                    </p>
                                </div>
                                <button
                                    onClick={() => setSelectedResponse(null)}
                                    className="p-2 hover:bg-muted rounded-full transition-colors"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto p-0">
                                <div className="p-5 bg-muted/10 border-b border-border">
                                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Lead Information</h4>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-xs text-muted-foreground">Phone</label>
                                            <p className="font-medium"><PhoneNumber phone={selectedResponse.conversation?.lead?.phoneNumber} /></p>
                                        </div>
                                        {selectedResponse.conversation?.lead?.email && (
                                            <div>
                                                <label className="text-xs text-muted-foreground">Email</label>
                                                <p className="font-medium">{selectedResponse.conversation?.lead?.email}</p>
                                            </div>
                                        )}
                                        {selectedResponse.conversation?.lead?.companyName && (
                                            <div>
                                                <label className="text-xs text-muted-foreground">Company</label>
                                                <p className="font-medium">{selectedResponse.conversation?.lead?.companyName}</p>
                                            </div>
                                        )}
                                        <div>
                                            <label className="text-xs text-muted-foreground">Flow</label>
                                            <p className="font-medium">{selectedResponse.flow?.name || "—"}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-muted-foreground">Category</label>
                                            <p className="font-medium">{selectedResponse.flow?.category?.replace(/_/g, ' ') || "—"}</p>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-5">
                                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Form Data</h4>
                                    <div className="border border-border rounded-lg overflow-hidden">
                                        <table className="w-full text-sm">
                                            <thead className="bg-muted/50 border-b border-border">
                                                <tr>
                                                    <th className="px-4 py-2 text-left font-medium text-muted-foreground w-1/3">Field</th>
                                                    <th className="px-4 py-2 text-left font-medium text-muted-foreground">Value</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border">
                                                {Object.entries(selectedResponse.responseData || {}).map(([key, value]) => (
                                                    <tr key={key} className="hover:bg-muted/10">
                                                        <td className="px-4 py-3 font-medium text-foreground">{key.replace(/_/g, ' ')}</td>
                                                        <td className="px-4 py-3 text-muted-foreground break-all">
                                                            {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                                                        </td>
                                                    </tr>
                                                ))}
                                                {Object.keys(selectedResponse.responseData || {}).length === 0 && (
                                                    <tr>
                                                        <td colSpan={2} className="px-4 py-8 text-center text-muted-foreground bg-muted/5">
                                                            No data fields captured.
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

export default function FlowResponsesPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center">
                <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
            </div>
        }>
            <ResponsesContent />
        </Suspense>
    );
}
