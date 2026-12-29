# Project-specific ProGuard / R8 rules.
# Default optimizations are enabled via proguard-android-optimize.txt in build.gradle.
# Individual AndroidX, Firebase, Glide, Reanimated, and OkHttp libraries supply
# their own consumer ProGuard rules; avoid blanket -keep rules so R8 can shrink unused code.

# Razorpay SDK
-keep class com.razorpay.** { *; }
-dontwarn com.razorpay.**

# React Native FastImage
-keep class com.dylanvann.fastimage.** { *; }
-dontwarn com.dylanvann.fastimage.**
-dontwarn com.bumptech.glide.**

# React Native Video / Media3 / ExoPlayer
-dontwarn com.brentvatne.react.**
-dontwarn com.google.android.exoplayer2.**

# React Native SVG / WebView / Reanimated
-dontwarn com.swmansion.reanimated.**
-dontwarn com.horcrux.svg.**
-dontwarn com.reactnativecommunity.webview.**

# OkHttp / Okio / Annotations
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.codehaus.mojo.animal_sniffer.**

# Firebase / Google Play Services
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

# RootEncoder RTMP Live Streaming & ScoreVerse Broadcast Bridge
-keep class com.scoreverse.sports.broadcast.** { *; }
-keep class com.pedro.** { *; }
-dontwarn com.pedro.**
-dontwarn org.slf4j.**
-dontwarn org.slf4j.impl.StaticLoggerBinder
