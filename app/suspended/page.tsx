import { logout } from "@/app/(auth)/actions";
import { Button } from "@/components/ui";

export default function Suspended() {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold">Workspace suspended</h1>
        <p className="mt-2 text-muted">This company workspace is currently suspended. Please contact NexHR support or your account owner to restore access.</p>
        <form action={logout} className="mt-6"><Button type="submit" variant="outline">Sign out</Button></form>
      </div>
    </div>
  );
}
