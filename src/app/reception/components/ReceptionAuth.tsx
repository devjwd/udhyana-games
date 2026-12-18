'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import styles from '../page.module.css';
import { signIn, signOut } from 'next-auth/react';
import toast from 'react-hot-toast';

interface ReceptionAuthProps {
  sessionUser?: { name?: string | null; email?: string | null; role?: string | null };
  onLoginSuccess: () => void;
}

export default function ReceptionAuth({ sessionUser, onLoginSuccess }: ReceptionAuthProps) {
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      const result = await signIn('credentials', {
        redirect: false,
        username: loginEmail.trim(),
        password: loginPassword,
      });

      if (result?.ok && !result.error) {
        toast.success('Logged in to Reception Desk!');
        onLoginSuccess();
      } else {
        setLoginError('Invalid credentials. Please verify your email and password.');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Login failed. Please try again.';
      setLoginError(message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <div className={styles.loginContainer}>
      <div className={styles.loginFrame}>
        <div className={styles.lounge}>
          <Image src="/images/lounge_interior.png" alt="" fill priority sizes="(max-width: 740px) 100vw, 530px" />
          <Image src="/images/full_logo.png" alt="Udhyana Games" width={148} height={60} unoptimized />
          <div><span>STAFF PORTAL</span><h1>Reception <br/>desk<span>.</span></h1></div>
        </div>
        <div className={styles.loginCard}>
          <div className={styles.loginHeader}>
            <h2 className={styles.loginBrand}>Staff sign in</h2>
            <p className={styles.loginSubtitle}>Use your staff or admin account to open the desk.</p>
          </div>

        {sessionUser && (
          <div className={styles.loginError} style={{ borderColor: 'rgba(255, 180, 0, 0.4)', background: 'rgba(255, 180, 0, 0.1)', color: '#ffb400' }}>
            Logged in as <strong>{sessionUser.name || sessionUser.email}</strong> (Role: {sessionUser.role || 'USER'}).<br />
            This account does not have Receptionist or Admin privileges.
          </div>
        )}

        {loginError && <div role="alert" className={styles.loginError}>{loginError}</div>}

        <form onSubmit={handleStaffLogin} className={styles.form}>
          <div className={styles.field}>
            <label htmlFor="desk-user" className={styles.label}>Email or username</label>
            <input
              type="text"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className={styles.input}
              id="desk-user" autoComplete="username" autoCapitalize="none" placeholder="Enter email or username"
              required
            />
          </div>

          <div className={styles.field}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="desk-pass" className={styles.label}>Password</label>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className={styles.reveal} aria-pressed={showPassword}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              type={showPassword ? 'text' : 'password'}
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className={styles.input}
              id="desk-pass" autoComplete="current-password" placeholder="Enter password"
              required
            />
          </div>

          <button type="submit" disabled={isLoggingIn} className={styles.loginBtn}>
            {isLoggingIn ? 'Signing in…' : 'Sign in'}
          </button>

          {sessionUser && (
            <button
              type="button"
              onClick={() => signOut()}
              className={styles.logoutBtn}
              style={{ marginTop: '0.5rem' }}
            >
              Sign Out Current Account
            </button>
          )}
        </form>
        </div>
      </div>
    </div>
  );
}
