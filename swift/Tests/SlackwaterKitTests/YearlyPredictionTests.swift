import Foundation
import XCTest
@testable import SlackwaterKit

final class YearlyPredictionTests: XCTestCase {
    private struct Fixture: Decodable {
        struct Constant: Decodable { let name: String; let amplitude: Double; let phase: Double }
        struct Point: Decodable { let time: String; let level: Double }
        let constants: [Constant]
        let points: [Point]
        let extremeStart: String
        let extremeEnd: String
        let extremes: [Point]
        let ihoAtMidnight: Double
        struct BoundaryConstant: Decodable {
            let name: String
            let amplitude: Double
            let phase: Double
            let time: String
            let level: Double
        }
        let boundaryConstants: [BoundaryConstant]
        let boundaryStart: String
        let boundaryEnd: String
    }

    func testOneHighWhenTheNewYearMovesItsTimeAcrossMidnight() throws {
        let fixture = try loadFixture("yearly-tide-prediction", as: Fixture.self)
        for c in fixture.boundaryConstants {
            let station = try Station(constituents: [.init(name: c.name, amplitude: c.amplitude, phase: c.phase)],
                                      nodeCorrections: .iho, nodal: .yearly)
            let extremes = station.extremes(from: parseISO(fixture.boundaryStart), to: parseISO(fixture.boundaryEnd),
                                            prominenceThreshold: 0)
            XCTAssertEqual(extremes.map(\.kind), [.high], c.name)
            let extreme = try XCTUnwrap(extremes.first)
            XCTAssertEqual(extreme.time.timeIntervalSince(parseISO(c.time)), 0, accuracy: 1)
            XCTAssertEqual(extreme.height, c.level, accuracy: 1e-6)
        }
    }

    func testYearlyTideAcrossNewYear() throws {
        let fixture = try loadFixture("yearly-tide-prediction", as: Fixture.self)
        let station = try Station(constituents: fixture.constants.map {
            HarmonicConstituent(name: $0.name, amplitude: $0.amplitude, phase: $0.phase)
        }, nodeCorrections: .schureman, nodal: .yearly)
        let points = station.heights(from: parseISO(fixture.points.first!.time),
                                     to: parseISO(fixture.points.last!.time), step: 3600)
        XCTAssertEqual(points.count, fixture.points.count)
        for (point, expected) in zip(points, fixture.points) {
            XCTAssertEqual(point.time, parseISO(expected.time))
            XCTAssertEqual(point.height, expected.level, accuracy: 1e-8)
            XCTAssertEqual(station.heights(from: point.time, to: point.time, step: 3600)[0].height,
                           expected.level, accuracy: 1e-8)
        }
        let extremes = station.extremes(from: parseISO(fixture.extremeStart), to: parseISO(fixture.extremeEnd))
        XCTAssertEqual(extremes.count, fixture.extremes.count)
        for (extreme, expected) in zip(extremes, fixture.extremes) {
            XCTAssertEqual(extreme.time.timeIntervalSince(parseISO(expected.time)), 0, accuracy: 1)
            XCTAssertEqual(extreme.height, expected.level, accuracy: 1e-8)
        }
        let iho = try Station(constituents: fixture.constants.map {
            HarmonicConstituent(name: $0.name, amplitude: $0.amplitude, phase: $0.phase)
        }, nodeCorrections: .iho, nodal: .yearly)
        let midnight = parseISO(fixture.points[1].time)
        XCTAssertEqual(iho.heights(from: midnight, to: midnight)[0].height, fixture.ihoAtMidnight, accuracy: 1e-8)
    }
}
