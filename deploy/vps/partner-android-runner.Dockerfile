FROM node:24-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git openjdk-17-jdk-headless unzip \
  && ln -s "$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")" /opt/jdk \
  && rm -rf /var/lib/apt/lists/*

ENV JAVA_HOME=/opt/jdk
ENV ANDROID_HOME=/opt/android-sdk
ENV ANDROID_SDK_ROOT=/opt/android-sdk
RUN install -d /opt/android-sdk/cmdline-tools/latest \
  && curl --fail --silent --show-error --location --max-time 120 \
     https://dl.google.com/android/repository/commandlinetools-linux-15859902_latest.zip -o /tmp/android-tools.zip \
  && echo '4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583  /tmp/android-tools.zip' | sha256sum -c \
  && unzip -q /tmp/android-tools.zip -d /tmp/android-tools \
  && mv /tmp/android-tools/cmdline-tools/* /opt/android-sdk/cmdline-tools/latest/ \
  && rm -rf /tmp/android-tools /tmp/android-tools.zip \
  && yes | /opt/android-sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=/opt/android-sdk --licenses >/dev/null \
  && /opt/android-sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=/opt/android-sdk --install \
     "platform-tools" "platforms;android-36" "build-tools;35.0.0" "build-tools;36.0.0" "ndk;27.1.12297006" "cmake;3.22.1"

ENV PARTNER_ANDROID_SIGNER_DIR=/var/lib/nexaflow-android/signers
ENV PARTNER_ANDROID_GRADLE_USER_HOME=/var/lib/nexaflow-android/gradle
ENV PARTNER_ANDROID_NPM_CACHE=/var/lib/nexaflow-android/npm
RUN install -d -m 0700 -o node -g node \
  /var/lib/nexaflow-android/signers /var/lib/nexaflow-android/gradle /var/lib/nexaflow-android/npm

WORKDIR /app
COPY --chown=node:node . .
USER node
EXPOSE 7837
CMD ["node", "deploy/vps/partner-android-runner.mjs"]
