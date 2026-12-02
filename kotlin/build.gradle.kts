import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm") version "2.4.21"
    jacoco
}

group = "io.openwaters"
version = "0.1.0"
repositories { mavenCentral() }
kotlin {
    jvmToolchain(17)
    compilerOptions { jvmTarget = JvmTarget.JVM_1_8 }
}
java {
    sourceCompatibility = JavaVersion.VERSION_1_8
    targetCompatibility = JavaVersion.VERSION_1_8
}
dependencies {
    testImplementation(platform("org.junit:junit-bom:5.14.4"))
    testImplementation(kotlin("test-junit5"))
    testImplementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}
tasks.test {
    useJUnitPlatform()
    val fixtures = layout.projectDirectory.dir("../fixtures")
    inputs.files(fixtures.asFileTree.matching { include("*.json"); exclude("iwls-fetch.json") })
    systemProperty("fixtures", fixtures.asFile.absolutePath)
}
// The engine and sources jars carry Foreman's tables from UTide, whose notice is in the root LICENSE.
tasks.withType<Jar>().configureEach { from(layout.projectDirectory.file("../LICENSE")) { into("META-INF") } }
jacoco { toolVersion = "0.8.13" }
tasks.jacocoTestReport {
    dependsOn(tasks.test)
    reports { xml.required = true; html.required = true }
    classDirectories.setFrom(sourceSets.main.get().output.asFileTree.matching {
        exclude("io/openwaters/slackwater/CatalogDataKt.class", "io/openwaters/slackwater/ForemanDataKt.class")
    })
}
tasks.jacocoTestCoverageVerification {
    dependsOn(tasks.test)
    classDirectories.setFrom(tasks.jacocoTestReport.get().classDirectories)
    violationRules {
        rule { limit { counter = "LINE"; minimum = "1.0".toBigDecimal() } }
    }
}
