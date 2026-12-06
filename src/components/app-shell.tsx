import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { stateQuery } from "@/lib/queries";
import { ChefHat, ClipboardList, Package, Settings, ShoppingBasket, ShoppingCart } from "lucide-react";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";

const tabs = [
  { to: "/", label: "Meals", icon: ChefHat },
  { to: "/pantry", label: "Pantry", icon: Package },
  { to: "/shopping", label: "List", icon: ShoppingBasket },
  { to: "/cart", label: "Cart", icon: ShoppingCart },
  { to: "/orders", label: "Orders", icon: ClipboardList },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { data } = useQuery(stateQuery);
  const lines = data?.orders.find((o) => o.status === "preview")?.cartLines ?? [];
  const cartCount = lines.reduce((a, l) => a + (l.unit ? 1 : l.quantity), 0);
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
        <ul className="mx-auto grid max-w-3xl grid-cols-6">
          {tabs.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                activeOptions={{ exact: to === "/" }}
                className="flex flex-col items-center gap-1 py-2.5 text-xs text-muted-foreground data-[status=active]:font-semibold data-[status=active]:text-primary"
              >
                <span className="relative">
                  <Icon className="size-5" />
                  {to === "/cart" && cartCount > 0 && (
                    <span data-testid="cart-count" className="absolute -right-2.5 -top-1.5 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold leading-4 text-accent-foreground">{Math.round(cartCount)}</span>
                  )}
                </span>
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
