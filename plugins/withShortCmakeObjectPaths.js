// Expo config plugin: keeps native (C++) object file paths short on Windows.
//
// The New Architecture compiles codegen C++ for each native library through CMake +
// ninja. CMake names object files after their absolute source path, so on Windows
// they easily pass the 260-character limit that ninja's bundled version enforces
// ("Filename longer than 260 characters"). CMake shortens such paths with a hash once
// they exceed CMAKE_OBJECT_PATH_MAX, but for Android targets that limit is 1000. Setting
// it to 250 (CMake's own value for native Windows builds) makes builds work from long
// project paths such as OneDrive folders. It must stay larger than the object
// *directory* length (~170 characters here), otherwise CMake does not shorten at all.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// @prudencemoney/short-cmake-object-paths';

module.exports = function withShortCmakeObjectPaths(config) {
  return withAppBuildGradle(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes(MARKER)) return cfg;
    const anchor = /defaultConfig\s*\{/;
    if (!anchor.test(src)) {
      throw new Error('withShortCmakeObjectPaths: defaultConfig block not found in app/build.gradle');
    }
    src = src.replace(
      anchor,
      (m) => `${m}
        ${MARKER}
        externalNativeBuild {
            cmake {
                arguments "-DCMAKE_OBJECT_PATH_MAX=250"
            }
        }`,
    );
    cfg.modResults.contents = src;
    return cfg;
  });
};
