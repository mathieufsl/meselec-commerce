import { Link, useNavigate } from "@tanstack/react-router";
import { LogOut, Settings, User } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDafAuth } from "@/finance/hooks/useDafAuth";
import { getPrenom } from "@/finance/lib/userDisplay";
import { cn } from "@/lib/utils";

export function DafProfileMenu({
  className,
  compact = false,
}: {
  className?: string;
  /** Avatar seul — pour les pages qui prennent déjà toute la largeur d'en-tête. */
  compact?: boolean;
}) {
  const { user, signOut } = useDafAuth();
  const navigate = useNavigate();
  const prenom = getPrenom(user);

  const handleSignOut = async () => {
    await signOut();
    void navigate({ to: "/login" });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            "flex h-10 items-center justify-center gap-2.5 rounded-md border-border/60 bg-background/95 px-1.5 transition-colors hover:bg-muted/70",
            !compact && "lg:justify-start lg:px-2.5",
            className,
          )}
          aria-label="Profil"
        >
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-primary/15 text-sm font-semibold text-primary">
              {prenom ? prenom.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
            </AvatarFallback>
          </Avatar>
          {!compact ? (
            <div className="hidden min-w-0 flex-1 text-left lg:block">
              <div className="truncate text-sm font-medium">{prenom || "Profil"}</div>
              <div className="truncate text-xs text-muted-foreground">Compte</div>
            </div>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem asChild>
          <Link to="/finance/reglages" className="flex cursor-pointer items-center gap-2">
            <Settings className="h-4 w-4" />
            Paramètres
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => void handleSignOut()}
          className="cursor-pointer text-destructive focus:text-destructive"
        >
          <LogOut className="mr-2 h-4 w-4" />
          Déconnexion
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
