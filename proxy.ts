import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/app/lib/supabase/server-client";

// /users/<handle> is the opt-in public dashboard (app/users/[handle]/page.tsx).
const PUBLIC_ROUTES = ["/", "/auth", "/invite", "/users"];
const AUTH_CALLBACK_PREFIX = "/auth/callback";

function isPublicRoute(path: string): boolean {
    return PUBLIC_ROUTES.some(
        (route) => path === route || (route !== "/" && path.startsWith(route))
    );
}

function isAuthCallback(path: string): boolean {
    return path.startsWith(AUTH_CALLBACK_PREFIX);
}

export async function proxy(req: NextRequest) {
    const path = req.nextUrl.pathname;

    // FORGE handlers authenticate the bearer token before any database access.
    // Keep this decision independent of the hosting provider's matcher compilation.
    if (/^\/api\/v1\/integrations\/forge\/(stats|activity|problems|contests)\/?$/.test(path)) {
        return NextResponse.next();
    }

    if (isAuthCallback(path)) {
        return NextResponse.next();
    }

    const supabase = await createSupabaseServerClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();

    const isPublic = isPublicRoute(path);
    const isOnboarding = path.startsWith("/onboarding");
    const isAuth = path.startsWith("/auth");
    const isEditingOnboarding = req.nextUrl.searchParams.get("edit") === "1";

    if (!user) {
        if (!isPublic) {
            // Remember where the user was headed (e.g. /link?code=…) so sign-in returns them there.
            const dest = new URL("/auth", req.url);
            dest.searchParams.set("redirect", path + req.nextUrl.search);
            return NextResponse.redirect(dest);
        }

        return NextResponse.next();
    }

    const { data: profile } = await supabase
        .from("profile")
        .select("onboarding_completed")
        .eq("user_id", user.id)
        .maybeSingle();

    const onboardingCompleted = profile?.onboarding_completed ?? false;

    if (isAuth) {
        const destination = onboardingCompleted ? "/dashboard" : "/onboarding";
        return NextResponse.redirect(new URL(destination, req.url));
    }

    if (isOnboarding && onboardingCompleted && !isEditingOnboarding) {
        return NextResponse.redirect(new URL("/dashboard", req.url));
    }

    if (!isPublic && !isOnboarding && !onboardingCompleted) {
        return NextResponse.redirect(new URL("/onboarding", req.url));
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        // api/public is the anonymous, opt-in public API. api/widget is a
        // token-authenticated API: no session lookup or auth redirects
        // (see app/api/public/v1/ and app/api/widget/v1/).
        "/((?!_next/static|_next/image|favicon.ico|api/public|api/widget|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
    ],
};
