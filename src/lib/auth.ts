import { NextAuthOptions, User as NextAuthUser } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import bcrypt from 'bcryptjs';
import prisma from './prisma';
import { env } from './env';
import { checkAuthThrottle, recordAuthFailure } from './rateLimit';

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: {
    strategy: 'jwt',
    maxAge: 12 * 60 * 60,
  },
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        username: { label: 'Gamer Tag', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, req): Promise<NextAuthUser | null> {
        if (!credentials?.username || !credentials?.password) {
          return null;
        }
        const identifier = credentials.username.trim();
        const normalizedIdentifier = identifier.toLowerCase();
        const normalizedPhone = normalizedIdentifier.replace(/[^\d]/g, '');
        const forwardedFor = req.headers?.['x-forwarded-for'];
        const ip = Array.isArray(forwardedFor)
          ? forwardedFor[0]
          : (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : 'unknown');
        const throttleKey = `login:${normalizedIdentifier}:${ip}`;
        const throttle = await checkAuthThrottle(throttleKey, {
          maxFailures: 5,
          windowMs: 15 * 60 * 1000,
          lockMs: 15 * 60 * 1000,
        });
        if (!throttle.allowed) {
          return null;
        }

        let user;
        if (normalizedIdentifier.includes('@')) {
          user = await prisma.user.findUnique({ where: { email: normalizedIdentifier } });
        } else if (/^\d+$/.test(normalizedPhone)) {
          user = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
        } else {
          user = await prisma.user.findFirst({
            where: {
              username: {
                equals: normalizedIdentifier,
                mode: 'insensitive',
              },
            },
          });
        }

        if (!user || !user.password) {
          await recordAuthFailure(throttleKey);
          return null;
        }

        if (user.status !== 'APPROVED') {
          await recordAuthFailure(throttleKey);
          return null;
        }

        const isValid = await bcrypt.compare(credentials.password, user.password);
        if (!isValid) {
          await recordAuthFailure(throttleKey);
          return null;
        }

        return {
          id: user.id,
          name: user.fullName || user.username,
          email: user.email,
          image: user.image,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      // On initial sign-in, attach the user id to the token
      if (user) {
        token.userId = user.id;
        token.role = user.role;
        token.roleCheckedAt = Date.now();
      } else if (token.userId) {
        const checkedAt = typeof token.roleCheckedAt === 'number' ? token.roleCheckedAt : 0;
        if (Date.now() - checkedAt > 5 * 60 * 1000) {
          const dbUser = await prisma.user.findUnique({
            where: { id: String(token.userId) },
            select: { role: true, username: true, status: true },
          });
          if (dbUser) {
            token.role = dbUser.status === 'APPROVED' ? dbUser.role : 'USER';
            token.username = dbUser.username;
          } else {
            token.userId = undefined;
            token.role = 'USER';
            token.username = undefined;
          }
          token.roleCheckedAt = Date.now();
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.userId) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.userId },
          select: {
            id: true,
            username: true,
            status: true,
            rank: true,
            sessionsCount: true,
            playtimeHours: true,
            loyaltyPoints: true,
            lifetimeEarnedXP: true,
            fullName: true,
            image: true,
            role: true,
          },
        });

        if (dbUser) {
          session.user.id = dbUser.id;
          session.user.username = dbUser.username;
          session.user.status = dbUser.status;
          session.user.rank = dbUser.rank;
          session.user.sessionsCount = dbUser.sessionsCount;
          session.user.playtimeHours = dbUser.playtimeHours;
          session.user.loyaltyPoints = dbUser.loyaltyPoints;
          session.user.lifetimeEarnedXP = dbUser.lifetimeEarnedXP;
          session.user.role = dbUser.status === 'APPROVED' ? dbUser.role : 'USER';
        } else {
          session.user.role = 'USER';
          session.user.status = 'REJECTED';
        }
      }
      return session;
    },
  },
  pages: {
    // Keep NextAuth's own redirect pointing somewhere useful.
    // The actual login UI is in the AuthModal, not a standalone page.
    signIn: '/',
  },
  secret: env.NEXTAUTH_SECRET,
};
