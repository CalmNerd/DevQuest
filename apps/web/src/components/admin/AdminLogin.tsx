"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Lock } from "lucide-react"
import { LoginButton } from "@/components/auth/LoginButton"

interface AdminLoginProps {
  /** True when a user is signed in but their GitHub account is not on the admin list. */
  signedIn: boolean
}

/**
 * Admin access is granted to specific GitHub accounts (ADMIN_GITHUB_IDS).
 * There is no admin password: sign in with GitHub, and the server checks the account.
 */
export function AdminLogin({ signedIn }: AdminLoginProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background to-muted/20 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <div className="flex items-center justify-center mb-4">
            <div className="p-3 rounded-full bg-primary/10">
              <Lock className="h-8 w-8 text-primary" />
            </div>
          </div>
          <CardTitle className="text-2xl text-center">Admin Access</CardTitle>
          <CardDescription className="text-center">
            {signedIn
              ? "Your GitHub account doesn't have admin access."
              : "Sign in with an admin GitHub account to continue."}
          </CardDescription>
        </CardHeader>
        {!signedIn && (
          <CardContent className="flex justify-center">
            <LoginButton returnUrl="/admin" />
          </CardContent>
        )}
      </Card>
    </div>
  )
}
