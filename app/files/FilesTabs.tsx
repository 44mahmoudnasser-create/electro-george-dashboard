"use client";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Library, ArrowLeftRight } from "lucide-react";

// تبويبات صفحة الملفات: المكتبة (الافتراضي) وسجل الاستلام والتسليم القديم
export default function FilesTabs({ current }: { current: "library" | "register" }) {
  const items = [
    { value: "library", href: "/files", label: "مكتبة الملفات", icon: Library },
    { value: "register", href: "/files?tab=register", label: "استلام وتسليم", icon: ArrowLeftRight },
  ] as const;
  return (
    <nav aria-label="أقسام الملفات" className="flex gap-1 border-b border-border">
      {items.map(it => {
        const on = it.value === current;
        return (
          <Link key={it.value} href={it.href} aria-current={on ? "page" : undefined}
            className={cn("-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors",
              on ? "border-accent font-semibold text-accent" : "border-transparent text-subtext hover:text-text")}>
            <it.icon className="size-3.5" />{it.label}
          </Link>
        );
      })}
    </nav>
  );
}
