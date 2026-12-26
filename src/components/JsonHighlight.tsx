"use client";

import React from "react";

/**
 * Lightweight, safe React JSON syntax highlighter for the dark wire transcript pane.
 * Uses token regex matching with React elements (no innerHTML injection).
 */
export function JsonHighlight({ value }: { value: string }) {
  if (!value) {
    return <span className="text-[#5e687a]">// Waiting for JSON-RPC exchange…</span>;
  }

  const lines = value.split("\n");
  const tokenRe = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

  return (
    <>
      {lines.map((line, lineIdx) => {
        const parts: React.ReactNode[] = [];
        let last = 0;
        let match: RegExpExecArray | null;
        tokenRe.lastIndex = 0;
        let key = 0;

        while ((match = tokenRe.exec(line)) !== null) {
          if (match.index > last) {
            parts.push(
              <span key={key++} className="text-[#94a3b8]">
                {line.slice(last, match.index)}
              </span>
            );
          }

          if (match[1] !== undefined && match[2] !== undefined) {
            // Object key
            parts.push(
              <span key={key++} className="text-[#7dd3fc]">
                {match[1]}
              </span>
            );
            parts.push(
              <span key={key++} className="text-[#94a3b8]">
                {match[2]}
              </span>
            );
          } else if (match[1] !== undefined) {
            // String literal
            parts.push(
              <span key={key++} className="text-[#a7f3d0]">
                {match[1]}
              </span>
            );
          } else if (match[3] !== undefined) {
            // Boolean / null
            parts.push(
              <span key={key++} className="text-[#fda4af]">
                {match[3]}
              </span>
            );
          } else {
            // Number
            parts.push(
              <span key={key++} className="text-[#fcd34d]">
                {match[0]}
              </span>
            );
          }

          last = match.index + match[0].length;
        }

        if (last < line.length) {
          parts.push(
            <span key={key++} className="text-[#94a3b8]">
              {line.slice(last)}
            </span>
          );
        }

        return (
          <div key={lineIdx} className="flex leading-[1.6]">
            <span className="w-8 shrink-0 select-none pr-3 text-right text-[#465063] tabular-nums">
              {lineIdx + 1}
            </span>
            <span className="whitespace-pre-wrap break-all">{parts}</span>
          </div>
        );
      })}
    </>
  );
}
