/**
 * Browser hardening headers for every page. The CSP is limited to directives that
 * cannot break scripts, styles or API calls (framing, base URL, plugins, form targets),
 * so it needs no per-deployment configuration.
 */
const securityHeaders = [
	{ key: 'X-Content-Type-Options', value: 'nosniff' },
	{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
	{ key: 'X-Frame-Options', value: 'DENY' },
	{ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
	{
		key: 'Content-Security-Policy',
		value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
	},
];

/** @type {import('next').NextConfig} */
const nextConfig = {
	reactStrictMode: true,
	output: 'standalone',
	poweredByHeader: false,
	async headers() {
		return [{ source: '/:path*', headers: securityHeaders }];
	},
	async redirects() {
		// The pricing page advertised plans that never existed.
		return [{ source: '/pricing', destination: '/', permanent: true }];
	},
};

export default nextConfig;
