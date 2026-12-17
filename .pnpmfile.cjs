// Zero 1.13 pins these packages to engine ranges that stop at Node 24.
// The SQLite package already ships Node 26 (ABI 147) binaries.
module.exports = {
	hooks: {
		readPackage(pkg) {
			if (
				(pkg.name === '@rocicorp/zero-sqlite3' && pkg.version === '1.2.0') ||
				(pkg.name === 'cloudevents' && pkg.version === '10.0.0')
			) {
				pkg.engines.node += ' || 26.x';
			}
			return pkg;
		}
	}
};
