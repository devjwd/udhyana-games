# Security Policy

## Reporting a Vulnerability

Please report suspected vulnerabilities privately to the project owner through the Udhyana Games administrative contact channel. Do not publish secrets or reproduce a vulnerability in public issues.

Include affected endpoint or component, reproduction steps, impact, and suggested remediation if available.

## Security Expectations

- Secrets must remain in environment variables or OS-local secret storage.
- Production database credentials, TV credentials, terminal secrets, and pod tokens must be rotated when exposed.
- Staff and administrator operations require authenticated staff access.
- Customer and transaction operations must be validated server-side.
