import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// CleverTree LLC owns the Android package namespace (matches net.clevertree.quizgate).
// Relay remains the runtime/platform; store/launcher brand is always "clevos".

val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("keystore.properties")
if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.inputStream().use { keystoreProperties.load(it) }
}

val releaseStorePath = (project.findProperty("KEYSTORE_PATH") as String?)
    ?: System.getenv("KEYSTORE_PATH")
    ?: keystoreProperties.getProperty("storeFile")
val releaseStorePassword = (project.findProperty("ANDROID_KEYSTORE_PASSWORD") as String?)
    ?: System.getenv("ANDROID_KEYSTORE_PASSWORD")
    ?: keystoreProperties.getProperty("storePassword")
val releaseKeyAlias = (project.findProperty("ANDROID_KEYSTORE_ALIAS") as String?)
    ?: System.getenv("ANDROID_KEYSTORE_ALIAS")
    ?: keystoreProperties.getProperty("keyAlias")
val releaseKeyPassword = (project.findProperty("ANDROID_KEY_PASSWORD") as String?)
    ?: System.getenv("ANDROID_KEY_PASSWORD")
    ?: keystoreProperties.getProperty("keyPassword")
val hasReleaseSigning = !releaseStorePath.isNullOrBlank()
    && !releaseStorePassword.isNullOrBlank()
    && !releaseKeyAlias.isNullOrBlank()
    && !releaseKeyPassword.isNullOrBlank()

// Lab override: ./gradlew … -PclevosBaseUrl=http://10.0.0.187:8090
val clevosBaseUrl = (project.findProperty("clevosBaseUrl") as String?)
    ?: System.getenv("CLEVOS_BASE_URL")
    ?: "https://clevos.app"

android {
    namespace = "net.clevertree.clevos"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.clevertree.clevos"
        minSdk = 26
        targetSdk = 35
        versionCode = 10
        versionName = "0.3.7"
        resValue("string", "app_name", "ClevOS")
        buildConfigField("String", "CLEVOS_BASE_URL", "\"$clevosBaseUrl\"")
        buildConfigField("String", "CLEVOS_ENTRY_PATH", "\"/\"")
        buildConfigField("boolean", "CLEVOS_OFFER_HOME", "false")
        manifestPlaceholders["usesCleartext"] = if (clevosBaseUrl.startsWith("http://")) "true" else "false"
    }

    flavorDimensions += "entry"
    productFlavors {
        create("shell") {
            dimension = "entry"
            resValue("string", "app_name", "ClevOS")
            buildConfigField("String", "CLEVOS_ENTRY_PATH", "\"/\"")
            // Offer flag is eligibility only; production Home remains gate-blocked in UI.
            buildConfigField("boolean", "CLEVOS_OFFER_HOME", "true")
        }
        create("standalone") {
            dimension = "entry"
            resValue("string", "app_name", "ClevOS")
            buildConfigField("String", "CLEVOS_ENTRY_PATH", "\"/\"")
            buildConfigField("boolean", "CLEVOS_OFFER_HOME", "false")
        }
        create("chat") {
            dimension = "entry"
            applicationIdSuffix = ".chat"
            versionNameSuffix = "-chat"
            // Still ClevOS-branded; Chat is the entry surface, not a second product.
            resValue("string", "app_name", "ClevOS")
            buildConfigField("String", "CLEVOS_ENTRY_PATH", "\"/chat/?surface=chat\"")
            buildConfigField("boolean", "CLEVOS_OFFER_HOME", "false")
        }
    }

    signingConfigs {
        create("release") {
            if (hasReleaseSigning) {
                storeFile = file(releaseStorePath!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            // Same applicationId as release so sideload -r fully replaces prior installs.
            versionNameSuffix = "-debug"
            resValue("string", "app_name", "ClevOS")
            // Allow LAN park http:// when -PclevosBaseUrl is set for lab testing.
            if (clevosBaseUrl.startsWith("http://")) {
                manifestPlaceholders["usesCleartext"] = "true"
            }
        }
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            manifestPlaceholders["usesCleartext"] = "false"
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    sourceSets.getByName("main").assets.srcDir(
        layout.buildDirectory.dir("generated/dayScheduleAssets")
    )
}

val copyDaySchedule = tasks.register<Copy>("copyDaySchedule") {
    from(rootProject.file("../../web/hooks/client/schedules/day.md"))
    into(layout.buildDirectory.dir("generated/dayScheduleAssets/schedules"))
}

tasks.named("preBuild").configure { dependsOn(copyDaySchedule) }
tasks.matching { it.name.startsWith("merge") && it.name.endsWith("Assets") }.configureEach {
    dependsOn(copyDaySchedule)
}

// Friendly artifact base name → clevos-<flavor>-<buildType>.apk
base {
    archivesName.set("clevos")
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")

    debugImplementation("androidx.compose.ui:ui-tooling")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
