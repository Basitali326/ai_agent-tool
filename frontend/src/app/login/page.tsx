import { Suspense } from "react";
import dynamic from "next/dynamic";

const LoginForm = dynamic(() => import("@/features/LoginForm"), {
  loading: () => <div className="skeleton h-72 w-full max-w-sm" />,
});

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <Suspense fallback={<div className="skeleton h-72 w-full max-w-sm" />}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
