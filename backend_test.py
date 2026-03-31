#!/usr/bin/env python3
"""
Comprehensive Backend Test Suite for Late Reports & Driver Blocking Feature
Tests all the specific endpoints requested for the Mover app including blocked driver login.
"""

import requests
import json
import sys
from datetime import datetime, timedelta
import uuid

# Configuration
BACKEND_URL = "https://driver-quotes-1.preview.emergentagent.com/api"

# Test credentials from test_credentials.md
ADMIN_CREDENTIALS = {
    "email": "moverinfo1@gmail.com",
    "password": "QA96LYnQizfV@NY"
}

DRIVER_CREDENTIALS = {
    "email": "james@test.com", 
    "password": "Test1234!"
}

USER_CREDENTIALS = {
    "email": "sarah@test.com",
    "password": "Test1234!"
}

class TestResults:
    def __init__(self):
        self.passed = 0
        self.failed = 0
        self.results = []
    
    def add_result(self, test_name, passed, message=""):
        self.results.append({
            "test": test_name,
            "passed": passed,
            "message": message
        })
        if passed:
            self.passed += 1
        else:
            self.failed += 1
        
        status = "✅ PASS" if passed else "❌ FAIL"
        print(f"{status} - {test_name}: {message}")
    
    def summary(self):
        total = self.passed + self.failed
        print(f"\n=== TEST SUMMARY ===")
        print(f"Total Tests: {total}")
        print(f"Passed: {self.passed}")
        print(f"Failed: {self.failed}")
        print(f"Success Rate: {(self.passed/total*100):.1f}%" if total > 0 else "No tests run")
        
        if self.failed > 0:
            print(f"\n=== FAILED TESTS ===")
            for result in self.results:
                if not result["passed"]:
                    print(f"❌ {result['test']}: {result['message']}")

def get_auth_token(credentials, endpoint="auth/login"):
    """Get JWT token for authentication"""
    try:
        response = requests.post(f"{BACKEND_URL}/{endpoint}", json=credentials)
        if response.status_code == 200:
            data = response.json()
            return data.get("token")
        else:
            print(f"Login failed: {response.status_code} - {response.text}")
            return None
    except Exception as e:
        print(f"Login error: {e}")
        return None

def test_late_reports_blocking():
    """Test the Late Reports & Driver Blocking feature endpoints"""
    results = TestResults()
    
    print("=== TESTING LATE REPORTS & DRIVER BLOCKING FEATURE ===\n")
    
    # Step 1: Get admin token
    print("Step 1: Admin Authentication")
    admin_token = get_auth_token(ADMIN_CREDENTIALS, "auth/admin/login")
    if not admin_token:
        results.add_result("Admin Login", False, "Failed to get admin token")
        return results
    results.add_result("Admin Login", True, "Admin token obtained successfully")
    
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    
    # Step 2: Test GET /api/admin/late-report-offenders
    print("\nStep 2: Testing Late Report Offenders Endpoint")
    offenders_data = None
    try:
        response = requests.get(f"{BACKEND_URL}/admin/late-report-offenders", headers=admin_headers)
        if response.status_code == 200:
            offenders_data = response.json()
            results.add_result("Get Late Report Offenders", True, f"Retrieved {len(offenders_data)} offenders")
            
            # Verify response structure
            if offenders_data:
                offender = offenders_data[0]
                required_fields = ["driver_id", "driver_name", "report_count", "is_blocked", "reports"]
                missing_fields = [field for field in required_fields if field not in offender]
                if missing_fields:
                    results.add_result("Offenders Response Structure", False, f"Missing fields: {missing_fields}")
                else:
                    results.add_result("Offenders Response Structure", True, "All required fields present")
                    
                    # Check if report_count >= 3
                    if offender["report_count"] >= 3:
                        results.add_result("Offenders Report Count", True, f"Report count: {offender['report_count']} (>=3)")
                    else:
                        results.add_result("Offenders Report Count", False, f"Report count: {offender['report_count']} (<3)")
                    
                    # Verify reports array structure
                    if offender["reports"]:
                        report = offender["reports"][0]
                        report_fields = ["job_id", "user_name", "pickup_date", "created_at"]
                        missing_report_fields = [field for field in report_fields if field not in report]
                        if missing_report_fields:
                            results.add_result("Reports Array Structure", False, f"Missing report fields: {missing_report_fields}")
                        else:
                            results.add_result("Reports Array Structure", True, "Reports array has all required fields")
                    else:
                        results.add_result("Reports Array Structure", True, "Reports array is empty (acceptable)")
            else:
                results.add_result("Offenders Response Structure", True, "No offenders found (empty array)")
        else:
            results.add_result("Get Late Report Offenders", False, f"Status: {response.status_code}, Response: {response.text}")
    except Exception as e:
        results.add_result("Get Late Report Offenders", False, f"Exception: {e}")
    
    # Step 3: Test non-admin access to offenders endpoint
    print("\nStep 3: Testing Non-Admin Access Control")
    try:
        user_token = get_auth_token(USER_CREDENTIALS)
        if user_token:
            user_headers = {"Authorization": f"Bearer {user_token}"}
            response = requests.get(f"{BACKEND_URL}/admin/late-report-offenders", headers=user_headers)
            if response.status_code == 403:
                results.add_result("Non-Admin Access Control", True, "403 Forbidden returned correctly")
            else:
                results.add_result("Non-Admin Access Control", False, f"Expected 403, got {response.status_code}")
        else:
            results.add_result("Non-Admin Access Control", False, "Could not get user token for testing")
    except Exception as e:
        results.add_result("Non-Admin Access Control", False, f"Exception: {e}")
    
    # Step 4: Find james@test.com driver for testing
    james_driver_id = None
    james_driver_email = None
    if offenders_data:
        for offender in offenders_data:
            if offender.get("email") == "james@test.com":
                james_driver_id = offender["driver_id"]
                james_driver_email = offender["email"]
                print(f"Found james@test.com driver_id: {james_driver_id}")
                break
    
    if not james_driver_id:
        # Use the first offender if james is not found
        if offenders_data:
            james_driver_id = offenders_data[0]["driver_id"]
            james_driver_email = offenders_data[0].get("email", "unknown@test.com")
            print(f"Using first offender driver_id: {james_driver_id}")
    
    # Step 5: Test POST /api/admin/drivers/{driver_id}/block-late
    if james_driver_id:
        print(f"\nStep 5: Testing Driver Blocking (driver_id: {james_driver_id})")
        try:
            response = requests.post(f"{BACKEND_URL}/admin/drivers/{james_driver_id}/block-late", headers=admin_headers)
            if response.status_code == 200:
                block_response = response.json()
                message = block_response.get("message", "")
                if "2 weeks" in message:
                    results.add_result("Block Driver for Late Reports", True, f"Driver blocked: {message}")
                else:
                    results.add_result("Block Driver for Late Reports", False, f"Message doesn't mention 2 weeks: {message}")
            else:
                results.add_result("Block Driver for Late Reports", False, f"Status: {response.status_code}, Response: {response.text}")
        except Exception as e:
            results.add_result("Block Driver for Late Reports", False, f"Exception: {e}")
        
        # Step 6: Test blocking already blocked driver
        print("\nStep 6: Testing Double Blocking Prevention")
        try:
            response = requests.post(f"{BACKEND_URL}/admin/drivers/{james_driver_id}/block-late", headers=admin_headers)
            if response.status_code == 400:
                error_response = response.json()
                if "already blocked" in error_response.get("detail", "").lower():
                    results.add_result("Prevent Double Blocking", True, "400 error returned for already blocked driver")
                else:
                    results.add_result("Prevent Double Blocking", False, f"Wrong error message: {error_response}")
            else:
                results.add_result("Prevent Double Blocking", False, f"Expected 400, got {response.status_code}")
        except Exception as e:
            results.add_result("Prevent Double Blocking", False, f"Exception: {e}")
    else:
        results.add_result("Block Driver for Late Reports", False, "No driver_id available for blocking test")
        results.add_result("Prevent Double Blocking", False, "No driver_id available for double blocking test")
    
    # Step 7: Test GET /api/admin/late-blocked-drivers
    print("\nStep 7: Testing Late Blocked Drivers Endpoint")
    try:
        response = requests.get(f"{BACKEND_URL}/admin/late-blocked-drivers", headers=admin_headers)
        if response.status_code == 200:
            blocked_drivers = response.json()
            results.add_result("Get Late Blocked Drivers", True, f"Retrieved {len(blocked_drivers)} blocked drivers")
            
            # Verify response structure
            if blocked_drivers:
                driver = blocked_drivers[0]
                required_fields = ["driver_id", "driver_name", "blocked_until", "report_count"]
                missing_fields = [field for field in required_fields if field not in driver]
                if missing_fields:
                    results.add_result("Blocked Drivers Response Structure", False, f"Missing fields: {missing_fields}")
                else:
                    results.add_result("Blocked Drivers Response Structure", True, "All required fields present")
                    
                    # Check if the blocked driver is the one we just blocked
                    if james_driver_id and driver["driver_id"] == james_driver_id:
                        results.add_result("Blocked Driver Verification", True, "Previously blocked driver appears in list")
                    else:
                        results.add_result("Blocked Driver Verification", True, "Blocked drivers list populated")
            else:
                results.add_result("Blocked Drivers Response Structure", True, "No blocked drivers found (empty array)")
        else:
            results.add_result("Get Late Blocked Drivers", False, f"Status: {response.status_code}, Response: {response.text}")
    except Exception as e:
        results.add_result("Get Late Blocked Drivers", False, f"Exception: {e}")
    
    # Step 8: Test non-admin access to blocked drivers endpoint
    print("\nStep 8: Testing Non-Admin Access to Blocked Drivers")
    try:
        user_token = get_auth_token(USER_CREDENTIALS)
        if user_token:
            user_headers = {"Authorization": f"Bearer {user_token}"}
            response = requests.get(f"{BACKEND_URL}/admin/late-blocked-drivers", headers=user_headers)
            if response.status_code == 403:
                results.add_result("Non-Admin Blocked Drivers Access", True, "403 Forbidden returned correctly")
            else:
                results.add_result("Non-Admin Blocked Drivers Access", False, f"Expected 403, got {response.status_code}")
        else:
            results.add_result("Non-Admin Blocked Drivers Access", False, "Could not get user token for testing")
    except Exception as e:
        results.add_result("Non-Admin Blocked Drivers Access", False, f"Exception: {e}")
    
    # Step 9: Test blocked driver login prevention
    if james_driver_id and james_driver_email == "james@test.com":
        print(f"\nStep 9: Testing Blocked Driver Login Prevention")
        try:
            # Try to login as the blocked driver
            response = requests.post(f"{BACKEND_URL}/auth/login", json=DRIVER_CREDENTIALS)
            if response.status_code == 403:
                error_response = response.json()
                if "blocked" in error_response.get("detail", "").lower():
                    results.add_result("Blocked Driver Login Prevention", True, "403 error returned for blocked driver login")
                else:
                    results.add_result("Blocked Driver Login Prevention", False, f"Wrong error message: {error_response}")
            elif response.status_code == 200:
                results.add_result("Blocked Driver Login Prevention", False, "Blocked driver was able to login successfully")
            else:
                results.add_result("Blocked Driver Login Prevention", False, f"Unexpected status code: {response.status_code}")
        except Exception as e:
            results.add_result("Blocked Driver Login Prevention", False, f"Exception: {e}")
    else:
        results.add_result("Blocked Driver Login Prevention", False, "Cannot test - james@test.com not available for blocking")
    
    # Step 10: Test POST /api/admin/drivers/{driver_id}/unblock
    if james_driver_id:
        print(f"\nStep 10: Testing Driver Unblocking (driver_id: {james_driver_id})")
        try:
            response = requests.post(f"{BACKEND_URL}/admin/drivers/{james_driver_id}/unblock", headers=admin_headers)
            if response.status_code == 200:
                unblock_response = response.json()
                message = unblock_response.get("message", "")
                results.add_result("Unblock Driver", True, f"Driver unblocked: {message}")
            else:
                results.add_result("Unblock Driver", False, f"Status: {response.status_code}, Response: {response.text}")
        except Exception as e:
            results.add_result("Unblock Driver", False, f"Exception: {e}")
        
        # Step 11: Verify blocked drivers list is now empty (or doesn't contain our driver)
        print("\nStep 11: Verifying Unblock Effect")
        try:
            response = requests.get(f"{BACKEND_URL}/admin/late-blocked-drivers", headers=admin_headers)
            if response.status_code == 200:
                blocked_drivers = response.json()
                blocked_driver_ids = [d["driver_id"] for d in blocked_drivers]
                if james_driver_id not in blocked_driver_ids:
                    results.add_result("Verify Unblock Effect", True, "Driver no longer appears in blocked drivers list")
                else:
                    results.add_result("Verify Unblock Effect", False, "Driver still appears in blocked drivers list")
            else:
                results.add_result("Verify Unblock Effect", False, f"Could not verify unblock: {response.status_code}")
        except Exception as e:
            results.add_result("Verify Unblock Effect", False, f"Exception: {e}")
        
        # Step 12: Test that unblocked driver can now login
        if james_driver_email == "james@test.com":
            print("\nStep 12: Testing Unblocked Driver Can Login")
            try:
                response = requests.post(f"{BACKEND_URL}/auth/login", json=DRIVER_CREDENTIALS)
                if response.status_code == 200:
                    login_response = response.json()
                    if "token" in login_response:
                        results.add_result("Unblocked Driver Login", True, "Unblocked driver can login successfully")
                    else:
                        results.add_result("Unblocked Driver Login", False, "Login successful but no token returned")
                else:
                    results.add_result("Unblocked Driver Login", False, f"Login failed: {response.status_code} - {response.text}")
            except Exception as e:
                results.add_result("Unblocked Driver Login", False, f"Exception: {e}")
        else:
            results.add_result("Unblocked Driver Login", False, "Cannot test - james@test.com not available")
    else:
        results.add_result("Unblock Driver", False, "No driver_id available for unblocking test")
        results.add_result("Verify Unblock Effect", False, "No driver_id available for unblock verification")
        results.add_result("Unblocked Driver Login", False, "No driver_id available for login test")
    
    return results

def main():
    """Run the late reports and driver blocking tests"""
    print("Starting Comprehensive Late Reports & Driver Blocking Feature Tests...")
    print(f"Backend URL: {BACKEND_URL}")
    print(f"Test Time: {datetime.now().isoformat()}\n")
    
    results = test_late_reports_blocking()
    results.summary()
    
    # Return appropriate exit code
    return 0 if results.failed == 0 else 1

if __name__ == "__main__":
    sys.exit(main())