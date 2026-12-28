import {
  Search,
  MoreVertical,
  MessageCircle,
  Loader2,
  UserPlus,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { getConversationTick } from "@/utils/getConversationTicks";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Conversation, Lead } from "@/lib/types";
import {
  checkWhatsAppNumber,
  createWhatsAppConversation,
} from "@/lib/whatsappApi";
import { toast } from "react-toastify";
import { useAuth } from "@/context/authContext";
import { formatPhone, getPhoneInfo, matchesPhone } from "@/lib/phoneNumber";
import { CountryFlag } from "@/components/phoneNumber";
import WhatsAppText from "@/components/whatsappText";
import ChatFilters, { type ChatCountry } from "./chatFilters";

/** How many chats show at first, and how many "Load more" adds. */
const CHATS_PER_PAGE = 50;

const digits = (phone?: string | null) => phone?.replace(/\D/g, "") || "";

/** Whether a chat shows the unread badge. */
const isUnread = (conv: Conversation) =>
  conv.lastMessageDirection === "inbound" && !!conv.unreadCount;

// Memoised so that opening a chat redraws two rows, not the whole list
const ConversationRow = memo(function ConversationRow({
  conv,
  index,
  isSelected,
  onSelect,
}: {
  conv: Conversation;
  index: number;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index % CHATS_PER_PAGE, 10) * 0.03 }}
      onClick={() => onSelect(conv.id)}
      className={`w-full px-4 py-3 border-b border-border/50 text-left transition-colors hover:bg-muted/50 ${isSelected ? "bg-muted" : ""
        }`}
    >
      <div className="flex items-start gap-3">
        <div className="relative flex-shrink-0">
          <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-accent-foreground font-semibold text-lg">
            {conv.companyName?.replace(/^\+/, "").charAt(0)?.toUpperCase() || "?"}
          </div>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1 gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <p className="text-sm sm:text-base font-semibold text-foreground truncate">
                {conv.companyName}
              </p>
              <CountryFlag phone={conv.phone} hasTooltip={false} />
            </div>

            <span className="text-[10px] sm:text-xs text-muted-foreground flex-shrink-0">
              {conv.lastActivity}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {getConversationTick(
                conv.lastMessageDirection,
                conv.lastMessageStatus,
              )}

              <p
                className={`text-sm truncate ${conv.hasUnread
                    ? "text-foreground"
                    : "text-muted-foreground"
                  }`}
              >
                <WhatsAppText text={conv.lastMessage} singleLine />
              </p>
            </div>

            {isUnread(conv) && (
              <span className="ml-2 min-w-[20px] h-5 px-2 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center">
                {conv.unreadCount}
              </span>
            )}
          </div>
        </div>
      </div>
    </motion.button>
  );
});

export default function ConversationList({
  conversations,
  assignedLeads = [],
  selected,
  onSelect,
  onReload,
}: {
  conversations: Conversation[];
  assignedLeads?: Lead[];
  selected: string;
  onSelect: (id: string) => void;
  onReload?: () => Promise<void>;
}) {
  const { user } = useAuth();
  const isSales = user?.role === "sales";
  const [searchQuery, setSearchQuery] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [creatingLeadId, setCreatingLeadId] = useState<number | null>(null);
  const [isLeadsOpen, setIsLeadsOpen] = useState(false); // ✅ State for bottom drawer
  const [whatsappCheckResult, setWhatsappCheckResult] = useState<{
    isOnWhatsApp: boolean;
    phoneNumber: string;
    conversationExists: boolean;
    conversationId?: string;
    lead?: {
      id: number;
      phoneNumber: string;
      companyName: string;
    };
  } | null>(null);

  const [leadsSearchQuery, setLeadsSearchQuery] = useState(""); // ✅ Local search for leads

  // The page passes a new onSelect on every render; the rows need a stable one
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  const [isUnreadOnly, setIsUnreadOnly] = useState(false);
  const [country, setCountry] = useState<ChatCountry | null>(null);
  // Opening an unread chat reads it, but it stays listed until another is opened
  const [openedId, setOpenedId] = useState<string | null>(null);
  const selectConversation = useCallback((id: string) => {
    setOpenedId(id);
    onSelectRef.current(id);
  }, []);

  const unreadChats = conversations.filter(isUnread).length;
  // Only countries that have chats, by name
  const countries = useMemo(() => {
    const byCode = new Map<string, ChatCountry>();
    for (const { phone } of conversations) {
      const { country: code, countryName } = getPhoneInfo(phone || "");
      if (!code) continue;
      const chats = (byCode.get(code)?.chats ?? 0) + 1;
      byCode.set(code, { code, name: countryName!, chats });
    }
    return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [conversations]);

  // Redrawing a long list can wait, so typing stays fast
  const listQuery = useDeferredValue(searchQuery);
  const filteredConversations = conversations.filter((conv) => {
    if (isUnreadOnly && !isUnread(conv) && conv.id !== openedId) return false;
    if (country && getPhoneInfo(conv.phone || "").country !== country.code) {
      return false;
    }
    const query = listQuery.toLowerCase();
    return (
      conv.companyName?.toLowerCase().includes(query) ||
      matchesPhone(conv.phone, query)
    );
  });

  // A new search or filter shows its first page; clearing it brings back what was loaded
  const listKey = `${listQuery}|${isUnreadOnly}|${country?.code ?? ""}`;
  const [loaded, setLoaded] = useState({ listKey, count: CHATS_PER_PAGE });
  const shownCount =
    loaded.listKey === listKey ? loaded.count : CHATS_PER_PAGE;
  const shownConversations = filteredConversations.slice(0, shownCount);

  const leadsWithoutChat = useMemo(() => {
    const chatPhones = new Set(conversations.map((c) => digits(c.phone)));
    return assignedLeads.filter(
      (lead) =>
        !chatPhones.has(
          digits(lead.mobile_number || (lead as any).phoneNumber),
        ),
    );
  }, [assignedLeads, conversations]);

  // Filter assigned leads based on LOCAL search query
  const displayedLeads = leadsWithoutChat.filter((lead) => {
    // Local Search filter
    if (leadsSearchQuery) {
      const query = leadsSearchQuery.toLowerCase();
      const name = lead.display_name || "";
      const phone = lead.mobile_number || (lead as any).phoneNumber || "";
      return (
        name.toLowerCase().includes(query) ||
        matchesPhone(phone, query)
      );
    }

    return true;
  });

  // Check if search query looks like a phone number
  const isPhoneNumber = (query: string) => {
    const digitsOnly = query.replace(/\D/g, "");
    return digitsOnly.length >= 10;
  };

  // Debounce WhatsApp number check
  useEffect(() => {
    if (!searchQuery || !isPhoneNumber(searchQuery)) {
      setWhatsappCheckResult(null);
      return;
    }

    // Don't check if we already have a conversation with this number
    const existingConv = conversations.find(
      (conv) =>
        conv.phone?.replace(/\D/g, "") === searchQuery.replace(/\D/g, ""),
    );
    if (existingConv) {
      setWhatsappCheckResult(null);
      return;
    }

    const timer = setTimeout(async () => {
      setIsChecking(true);
      try {
        const result = await checkWhatsAppNumber(searchQuery);
        setWhatsappCheckResult(result);
      } catch (error) {
        console.error("Error checking WhatsApp number:", error);
        setWhatsappCheckResult(null);
      } finally {
        setIsChecking(false);
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [searchQuery, conversations]);

  // Handle creating a new conversation
  const handleStartChat = async () => {
    if (!whatsappCheckResult || isCreating) return;

    setIsCreating(true);
    try {
      if (whatsappCheckResult.conversationExists) {
        // Open existing conversation
        onSelect(whatsappCheckResult.conversationId!);
        setSearchQuery("");
        setWhatsappCheckResult(null);
      } else {
        // Create new conversation
        const result = await createWhatsAppConversation(
          whatsappCheckResult.phoneNumber,
          whatsappCheckResult.lead?.companyName ||
          whatsappCheckResult.phoneNumber,
        );

        // Reload conversations list to include the new one
        if (onReload) {
          await onReload();
        }

        // Open the new conversation
        onSelect(result.conversationId);
        setSearchQuery("");
        setWhatsappCheckResult(null);

        toast.success("Conversation created successfully!");
      }
    } catch (error: any) {
      console.error("Error starting chat:", error);
      const errorMessage =
        error.response?.data?.message ||
        "Failed to start conversation. Please try again.";
      toast.error(errorMessage);
    } finally {
      setIsCreating(false);
    }
  };

  const handleLeadClick = async (lead: Lead) => {
    if (isCreating || creatingLeadId) return;

    // Check types mapping (mobile_number vs phoneNumber)
    const phoneNumber = lead.mobile_number || (lead as any).phoneNumber;
    const companyName = lead.company_name || (lead as any).companyName;

    if (!phoneNumber) {
      toast.error("Lead has no phone number");
      return;
    }

    setCreatingLeadId(lead.id);
    try {
      const result = await createWhatsAppConversation(
        phoneNumber,
        companyName || phoneNumber,
      );

      if (onReload) {
        await onReload();
      }
      onSelect(result.conversationId);
      setLeadsSearchQuery(""); // Clear search after selection
      setIsLeadsOpen(false); // Close drawer
    } catch (error) {
      console.error("Failed to start chat with lead", error);
      toast.error("Failed to start chat");
    } finally {
      setCreatingLeadId(null);
    }
  };

  return (
    <div className="w-full md:w-80 lg:w-96 xl:w-[420px] bg-card border-r border-border flex flex-col h-full">
      <div className="bg-card p-3 flex items-center justify-between border-b border-border">
        <h2 className="text-xl font-semibold text-foreground">Chats</h2>
        <div className="flex items-center gap-4">
          <motion.button
            whileHover={{ scale: 1.1, backgroundColor: "rgba(0,0,0,0.05)" }}
            whileTap={{ scale: 0.95 }}
            className="p-2 rounded-full"
          >
            <MoreVertical className="w-5 h-5 text-muted-foreground" />
          </motion.button>
        </div>
      </div>

      {/* RELATIVE CONTAINER FOR SEARCH + LIST + DRAWER */}
      <div className="flex-1 relative flex flex-col overflow-hidden bg-background">
        {/* Main Search Bar (Included in relative container so drawer covers it) */}
        <div className="flex-none px-3 py-2 bg-card border-b border-border">
          <div className="flex items-center gap-3 bg-muted/50 rounded-lg px-4 py-2">
            <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <input
              type="text"
              placeholder="Search or start new chat"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-transparent text-sm outline-none w-full text-foreground placeholder:text-muted-foreground"
            />
            {isChecking && (
              <Loader2 className="w-4 h-4 text-muted-foreground animate-spin" />
            )}
          </div>
          <ChatFilters
            isUnreadOnly={isUnreadOnly}
            unreadChats={unreadChats}
            countries={countries}
            country={country}
            onUnreadOnlyChange={(isOn) => {
              setIsUnreadOnly(isOn);
              setOpenedId(null);
            }}
            onCountryChange={setCountry}
          />
        </div>

        {/* MAIN CONVERSATION LIST (Scrollable) */}
        <div
          className={`flex-1 overflow-y-auto pb-[64px] ${isLeadsOpen ? "invisible" : "visible"}`}
        >
          {/* WhatsApp Number Check Result */}
          {whatsappCheckResult &&
            whatsappCheckResult.isOnWhatsApp &&
            filteredConversations.length === 0 && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="px-4 py-3 border-b border-border/50 bg-muted/30"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {whatsappCheckResult.lead?.companyName ||
                          formatPhone(whatsappCheckResult.phoneNumber)}
                      </p>
                      <CountryFlag phone={whatsappCheckResult.phoneNumber} hasTooltip={false} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatPhone(whatsappCheckResult.phoneNumber)}
                    </p>
                  </div>
                  <motion.button
                    whileHover={{ scale: isCreating ? 1 : 1.05 }}
                    whileTap={{ scale: isCreating ? 1 : 0.95 }}
                    onClick={handleStartChat}
                    disabled={isCreating}
                    className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Creating...
                      </>
                    ) : (
                      <>
                        <MessageCircle className="w-4 h-4" />
                        Chat
                      </>
                    )}
                  </motion.button>
                </div>
              </motion.div>
            )}

          {/* List Items */}
          {shownConversations.map((conv, i) => (
            <ConversationRow
              key={conv.id}
              conv={conv}
              index={i}
              isSelected={selected === conv.id}
              onSelect={selectConversation}
            />
          ))}

          {filteredConversations.length > shownCount && (
            <div className="flex flex-col items-center gap-2 px-4 py-4">
              <button
                type="button"
                onClick={() =>
                  setLoaded({ listKey, count: shownCount + CHATS_PER_PAGE })
                }
                className="rounded-full border border-border bg-card px-5 py-2 text-sm font-medium text-primary transition-colors hover:bg-muted"
              >
                Load more
              </button>
              <p className="text-xs text-muted-foreground">
                Showing {shownCount} of {filteredConversations.length} chats
              </p>
            </div>
          )}

          {/* No results message */}
          {(searchQuery || isUnreadOnly || country) &&
            filteredConversations.length === 0 &&
            !whatsappCheckResult &&
            !isChecking && (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-muted-foreground">
                  {searchQuery
                    ? "No conversations found"
                    : `No ${isUnreadOnly ? "unread " : ""}chats${country ? ` from ${country.name}` : ""}`}
                </p>
              </div>
            )}
        </div>

        {/* COLLAPSED FOOTER (Visible when drawer closed) */}
        {!isLeadsOpen && isSales && assignedLeads.length > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-[64px] border-t border-border bg-card z-10">
            <button
              onClick={() => setIsLeadsOpen(true)}
              className="w-full h-full flex items-center justify-between px-4 hover:bg-muted/50 transition-colors cursor-pointer outline-none"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-primary" />
                <span className="text-sm font-semibold text-foreground">
                  Assigned to you
                </span>
                <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded-full font-medium">
                  {leadsWithoutChat.length}
                </span>
              </div>
              <ChevronUp className="w-5 h-5 text-muted-foreground" />
            </button>
          </div>
        )}

        {/* EXPANDED DRAWER (Slide Up) */}
        <AnimatePresence>
          {isLeadsOpen && isSales && (
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{
                type: "spring",
                damping: 30, // Increased damping for less "pop" / bounce
                stiffness: 300, // Keep stiffness
                mass: 0.8, // Slightly lighter feel
              }}
              className="absolute inset-0 bg-background z-20 flex flex-col shadow-[-5px_0_15px_rgba(0,0,0,0.1)]" // Added shadow
            >
              {/* Drawer Header - Clickable to Close */}
              <div
                onClick={() => setIsLeadsOpen(false)}
                className="flex-none h-[64px] border-b border-border flex items-center justify-between px-4 bg-card cursor-pointer hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-primary" />
                  <span className="text-sm font-semibold text-foreground">
                    Assigned to you
                  </span>
                  <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded-full font-medium">
                    {displayedLeads.length}
                  </span>
                </div>
                {/* Button visual only since parent handles click */}
                <div className="p-2 rounded-full">
                  <ChevronDown className="w-5 h-5 text-muted-foreground" />
                </div>
              </div>

              {/* Drawer Search */}
              <div className="flex-none px-3 py-2 border-b border-border bg-card">
                <div className="flex items-center gap-3 bg-muted/50 rounded-lg px-4 py-2">
                  <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <input
                    type="text"
                    placeholder="Search assigned leads..."
                    value={leadsSearchQuery}
                    onChange={(e) => setLeadsSearchQuery(e.target.value)}
                    className="bg-transparent text-sm outline-none w-full text-foreground placeholder:text-muted-foreground"
                    autoFocus
                  />
                </div>
              </div>

              {/* Leads List */}
              <div className="flex-1 overflow-y-auto">
                {displayedLeads.map((lead) => {
                  const phone = lead.mobile_number || (lead as any).phoneNumber;
                  const name = lead.display_name;

                  return (
                    <motion.button
                      key={lead.id}
                      layout
                      onClick={() => handleLeadClick(lead)}
                      disabled={creatingLeadId === lead.id}
                      className="w-full px-4 py-3 border-b border-border/50 text-left transition-colors hover:bg-muted/50 group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors">
                          {creatingLeadId === lead.id ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            <UserPlus className="w-5 h-5" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-foreground truncate">
                              {name || formatPhone(phone || "")}
                            </p>
                            <CountryFlag phone={phone} hasTooltip={false} />
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            Start conversation
                          </p>
                        </div>
                      </div>
                    </motion.button>
                  );
                })}
                {displayedLeads.length === 0 && (
                  <div className="px-4 py-8 text-center text-muted-foreground text-sm">
                    No assigned leads found.
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
