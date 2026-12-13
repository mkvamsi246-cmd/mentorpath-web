"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/login/");
  }, [router]);

  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}>
      <p style={{ fontSize: 15, color: "var(--g500)" }}>
        Redirecting to <a href="/login/" style={{ color: "var(--navy)", fontWeight: 700 }}>Sign In</a>…
      </p>
    </div>
  );
}
