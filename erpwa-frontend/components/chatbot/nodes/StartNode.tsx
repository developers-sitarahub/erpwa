import React, { memo, useState } from "react";
import { Handle, Position, NodeProps, useReactFlow } from "reactflow";
import { Check, Rocket, X } from "lucide-react";
import { cleanKeyword, getKeywords } from "@/lib/workflowKeywords";

const StartNode = ({ id, data, selected }: NodeProps) => {
  const { setNodes } = useReactFlow();
  const [draft, setDraft] = useState("");
  const keywords = getKeywords(data);

  const setKeywords = (next: string[]) =>
    setNodes((nds) =>
      nds.map((node) =>
        node.id === id
          ? {
              ...node,
              data: {
                ...node.data,
                keywords: next,
                triggerKeyword: next.join(" | "),
              },
            }
          : node,
      ),
    );

  // The whole text is one keyword, even with several words or commas
  const addKeyword = () => {
    const keyword = cleanKeyword(draft);
    setDraft("");
    if (!keyword) return;
    if (keywords.some((k) => k.toLowerCase() === keyword.toLowerCase())) return;
    setKeywords([...keywords, keyword]);
  };

  return (
    <div className="relative w-72">
      <div
        className={`shadow-xl rounded-xl overflow-hidden bg-white dark:bg-slate-800 border-2 transition-all duration-300 ${
          selected
            ? "border-purple-500 shadow-[0_0_20px_rgba(168,85,247,0.5)] bg-purple-500/5"
            : "border-purple-500/30 shadow-[0_0_5px_rgba(168,85,247,0.1)] hover:border-purple-500/60 hover:shadow-[0_0_10px_rgba(168,85,247,0.2)]"
        }`}
      >
        {/* Node Header */}
        <div className="bg-gray-50/80 dark:bg-slate-900/80 px-3 py-2 border-b border-gray-100 dark:border-slate-700 flex items-center justify-between rounded-t-xl">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-purple-500 flex items-center justify-center text-white">
              <Rocket size={12} />
            </div>
            <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Start Flow
            </span>
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-slate-800 space-y-3">
          <div className="space-y-2 nodrag">
            <label
              htmlFor={`keyword-${id}`}
              className="text-[11px] font-bold text-gray-500 dark:text-gray-400"
            >
              Trigger keywords
            </label>

            {keywords.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {keywords.map((keyword) => (
                  <li
                    key={keyword}
                    className="flex items-center gap-1 max-w-full rounded-md bg-purple-500/10 text-purple-700 dark:text-purple-300 pl-2 pr-1 py-1 text-xs font-medium"
                  >
                    <span className="wrap-break-word min-w-0">{keyword}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setKeywords(keywords.filter((k) => k !== keyword))
                      }
                      aria-label={`Remove ${keyword}`}
                      className="shrink-0 rounded p-0.5 hover:bg-purple-500/20"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex gap-1.5">
              <input
                id={`keyword-${id}`}
                type="text"
                className="flex-1 min-w-0 text-xs bg-gray-50 dark:bg-slate-900 dark:text-gray-200 p-2 rounded-md focus:ring-1 focus:ring-purple-500 outline-none"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  addKeyword();
                }}
                onBlur={addKeyword}
                placeholder="e.g. Yes, I'm interested"
              />
              <button
                type="button"
                onClick={addKeyword}
                className="shrink-0 px-3 bg-purple-500 text-white text-xs font-bold rounded-md flex items-center gap-1 hover:bg-purple-600 transition-colors"
              >
                <Check size={12} /> Save
              </button>
            </div>

            <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-snug">
              Type a word or a whole sentence and press Enter. Then click Save
              Workflow at the top.
            </p>
          </div>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="w-3 h-3 bg-purple-500 border-2 border-white dark:border-slate-900 shadow-sm"
      />
    </div>
  );
};

export default memo(StartNode);
