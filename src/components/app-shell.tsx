import { Link } from "@tanstack/react-router";
import { ChefHat, ClipboardList, Package, Settings, ShoppingBasket } from "lucide-react";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";

const tabs = [
  { to: "/", label: "Meals", icon: ChefHat },
  { to: "/pantry", label: "Pantry", icon: Package },
  { to: "/shopping", label: "List", icon: ShoppingBasket },
  { to: "/orders", label: "Orders", icon: ClipboardList },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background font-sans text-foreground">
      <header className="mx-auto flex max-w-3xl items-center gap-2 px-5 pt-6 pb-2">
        <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground">
          <ChefHat className="size-5" />
        </span>
        <span className="font-display text-xl font-bold tracking-tight">Pantry &amp; Plate</span>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-28 pt-2">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 backdrop-blur">
        <ul className="mx-auto grid max-w-3xl grid-cols-5">
          {tabs.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                activeOptions={{ exact: to === "/" }}
                className="flex flex-col items-center gap-1 py-2.5 text-xs text-muted-foreground data-[status=active]:font-semibold data-[status=active]:text-primary"
              >
                <Icon className="size-5" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Toaster position="top-center" />
    </div>
  );
}
